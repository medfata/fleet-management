import { SupabaseClient } from '@supabase/supabase-js';
import { EventStore } from '@fleet/event-store';
import { createEvent, eventBus } from '@fleet/domain';
import { randomUUID } from 'crypto';
import { AVLRecord, IO_IGNITION, IO_TOTAL_ODOMETER, IO_FUEL_LEVEL, IO_DTC_CODE } from '../parsers/teltonika.js';

interface DeviceState {
  vehicleId: string;
  tenantId: string;
  imei: string;
  ignitionOn: boolean;
  currentTripId?: string;
  tripStartOdometer?: number;
  tripStartLat?: number;
  tripStartLng?: number;
  tripStartedAt?: Date;
  speedReadings: number[];
}

const deviceStates = new Map<string, DeviceState>();

export async function handleAVLRecord(
  record: AVLRecord,
  imei: string,
  eventStore: EventStore,
  supabase: SupabaseClient
): Promise<void> {
  const state = deviceStates.get(imei);
  if (!state) {
    console.warn(`[TelemetryHandler] Unknown IMEI: ${imei}`);
    return;
  }

  const { vehicleId, tenantId } = state;
  const odometerKm = getOdometer(record);

  // GPS position event
  const gpsEvent = createEvent({
    type: 'GPSPositionReceived',
    aggregateId: vehicleId,
    aggregateType: 'Vehicle',
    tenantId,
    version: 1,
    payload: {
      vehicleId,
      lat: record.lat,
      lng: record.lng,
      speedKmh: record.speed,
      heading: record.angle,
      altitudeM: record.altitude,
      satelliteCount: record.satellites,
      odometerKm,
      deviceTimestamp: record.timestamp.toISOString(),
    },
  });

  await eventStore.append([gpsEvent]);
  eventBus.publish(gpsEvent);

  // Update vehicle_positions read model directly (low-latency)
  await supabase.from('vehicle_positions').upsert({
    vehicle_id: vehicleId,
    tenant_id: tenantId,
    lat: record.lat,
    lng: record.lng,
    speed_kmh: record.speed,
    heading: record.angle,
    altitude_m: record.altitude,
    ignition_on: state.ignitionOn,
    odometer_km: odometerKm,
    updated_at: new Date().toISOString(),
  });

  // Update vehicle odometer
  await supabase.from('vehicles')
    .update({ odometer_km: odometerKm, last_seen_at: new Date().toISOString() })
    .eq('id', vehicleId);

  // Ignition state change
  const ignition = record.ioElements.get(IO_IGNITION);
  const newIgnitionOn = ignition === 1;

  if (newIgnitionOn !== state.ignitionOn) {
    if (newIgnitionOn) {
      await handleIgnitionOn(record, state, vehicleId, tenantId, odometerKm, eventStore);
    } else {
      await handleIgnitionOff(record, state, vehicleId, tenantId, odometerKm, eventStore, supabase);
    }
    state.ignitionOn = newIgnitionOn;
  }

  if (state.currentTripId) {
    state.speedReadings.push(record.speed);
  }

  // Check for DTC fault codes
  const dtcCode = record.ioElements.get(IO_DTC_CODE);
  if (dtcCode && dtcCode !== 0) {
    await handleEngineFault(String(dtcCode), vehicleId, tenantId, odometerKm, eventStore);
  }

  // Speed threshold check (default: 120 km/h)
  if (record.speed > 120) {
    const speedEvent = createEvent({
      type: 'SpeedThresholdExceeded',
      aggregateId: vehicleId,
      aggregateType: 'Vehicle',
      tenantId,
      version: 1,
      payload: {
        vehicleId,
        speedKmh: record.speed,
        thresholdKmh: 120,
        lat: record.lat,
        lng: record.lng,
      },
    });
    await eventStore.append([speedEvent]);
    eventBus.publish(speedEvent);
  }
}

async function handleIgnitionOn(
  record: AVLRecord,
  state: DeviceState,
  vehicleId: string,
  tenantId: string,
  odometerKm: number,
  eventStore: EventStore
) {
  const tripId = randomUUID();
  state.currentTripId = tripId;
  state.tripStartOdometer = odometerKm;
  state.tripStartLat = record.lat;
  state.tripStartLng = record.lng;
  state.tripStartedAt = record.timestamp;
  state.speedReadings = [];

  const ignEvent = createEvent({
    type: 'IgnitionTurnedOn',
    aggregateId: vehicleId,
    aggregateType: 'Vehicle',
    tenantId,
    version: 1,
    payload: { vehicleId, lat: record.lat, lng: record.lng, odometerKm },
  });

  const tripEvent = createEvent({
    type: 'TripStarted',
    aggregateId: tripId,
    aggregateType: 'Trip',
    tenantId,
    version: 1,
    payload: {
      vehicleId,
      startLat: record.lat,
      startLng: record.lng,
      startOdometerKm: odometerKm,
    },
  });

  await eventStore.append([ignEvent, tripEvent]);
  eventBus.publish(ignEvent);
  eventBus.publish(tripEvent);
}

async function handleIgnitionOff(
  record: AVLRecord,
  state: DeviceState,
  vehicleId: string,
  tenantId: string,
  odometerKm: number,
  eventStore: EventStore,
  supabase: SupabaseClient
) {
  const ignEvent = createEvent({
    type: 'IgnitionTurnedOff',
    aggregateId: vehicleId,
    aggregateType: 'Vehicle',
    tenantId,
    version: 1,
    payload: { vehicleId, lat: record.lat, lng: record.lng, odometerKm },
  });

  const events = [ignEvent];

  if (state.currentTripId && state.tripStartedAt) {
    const tripEvent = createEvent({
      type: 'TripEnded',
      aggregateId: state.currentTripId,
      aggregateType: 'Trip',
      tenantId,
      version: 1,
      payload: {
        vehicleId,
        endLat: record.lat,
        endLng: record.lng,
        endOdometerKm: odometerKm,
      },
    });

    const durationMs = record.timestamp.getTime() - state.tripStartedAt.getTime();
    const durationMinutes = Math.round(durationMs / 60000);
    const distanceKm = odometerKm - (state.tripStartOdometer ?? 0);
    const speeds = state.speedReadings;
    const avgSpeed = speeds.length > 0 ? speeds.reduce((a, b) => a + b, 0) / speeds.length : 0;
    const maxSpeed = speeds.length > 0 ? Math.max(...speeds) : 0;

    const summaryEvent = createEvent({
      type: 'TripSummaryGenerated',
      aggregateId: state.currentTripId,
      aggregateType: 'Trip',
      tenantId,
      version: 1,
      payload: {
        tripId: state.currentTripId,
        vehicleId,
        startedAt: state.tripStartedAt.toISOString(),
        endedAt: record.timestamp.toISOString(),
        distanceKm,
        durationMinutes,
        avgSpeedKmh: Math.round(avgSpeed),
        maxSpeedKmh: maxSpeed,
      },
    });

    events.push(tripEvent, summaryEvent);

    // Persist trip to read model
    await supabase.from('trips').insert({
      id: state.currentTripId,
      vehicle_id: vehicleId,
      tenant_id: tenantId,
      started_at: state.tripStartedAt.toISOString(),
      ended_at: record.timestamp.toISOString(),
      distance_km: distanceKm,
      avg_speed_kmh: Math.round(avgSpeed),
      max_speed_kmh: maxSpeed,
      start_lat: state.tripStartLat,
      start_lng: state.tripStartLng,
      end_lat: record.lat,
      end_lng: record.lng,
      start_odometer: state.tripStartOdometer,
      end_odometer: odometerKm,
    });

    state.currentTripId = undefined;
    state.tripStartOdometer = undefined;
    state.speedReadings = [];
  }

  await eventStore.append(events);
  events.forEach((e) => eventBus.publish(e));
}

async function handleEngineFault(
  dtcCode: string,
  vehicleId: string,
  tenantId: string,
  odometerKm: number,
  eventStore: EventStore
) {
  const faultEvent = createEvent({
    type: 'EngineFaultDetected',
    aggregateId: vehicleId,
    aggregateType: 'Vehicle',
    tenantId,
    version: 1,
    payload: {
      vehicleId,
      dtcCode,
      description: `OBD-II fault code: ${dtcCode}`,
      severity: 'warning',
      odometerKm,
    },
  });
  await eventStore.append([faultEvent]);
  eventBus.publish(faultEvent);
}

function getOdometer(record: AVLRecord): number {
  const raw = record.ioElements.get(IO_TOTAL_ODOMETER);
  if (raw === undefined) return 0;
  // Convert meters to km
  return Number(raw) / 1000;
}

export function registerDevice(
  imei: string,
  vehicleId: string,
  tenantId: string
): void {
  deviceStates.set(imei, {
    vehicleId,
    tenantId,
    imei,
    ignitionOn: false,
    speedReadings: [],
  });
}

export function getDeviceState(imei: string): DeviceState | undefined {
  return deviceStates.get(imei);
}
