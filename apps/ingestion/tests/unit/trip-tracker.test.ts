/**
 * Unit tests — Telemetry handler / trip-tracker state machine
 *
 * Tests the handleAVLRecord function in isolation using:
 *   - In-memory MockEventStore (no real DB)
 *   - MockSupabaseClient     (no real network)
 *   - Manually constructed AVLRecord objects
 *
 * Covers: GPS events, ignition transitions, trip lifecycle,
 *         odometer tracking, DTC fault detection, speed thresholds.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  handleAVLRecord,
  registerDevice,
  getDeviceState,
} from '../../src/handlers/telemetry-handler.js';
import { MockEventStore }    from '../mocks/event-store.mock.js';
import { MockSupabaseClient } from '../mocks/supabase.mock.js';
import type { AVLRecord }    from '../../src/parsers/teltonika.js';
import { IO }                from '../../src/parsers/teltonika.js';

// ── Helpers ───────────────────────────────────────────────────────────────────
const IMEI       = '356307042441013';
const VEHICLE_ID = 'vehicle-001';
const TENANT_ID  = 'tenant-001';

function makeRecord(overrides: Partial<AVLRecord> & { ios?: Map<number, number | bigint> } = {}): AVLRecord {
  const { ios, ...rest } = overrides;
  return {
    timestamp:  new Date('2026-03-27T09:00:00Z'),
    priority:   0,
    lat:        33.5731,
    lng:        -7.5898,
    altitude:   52,
    angle:      0,
    satellites: 9,
    speed:      0,
    ioElements: ios ?? new Map(),
    eventIOId:  0,
    ...rest,
  };
}

function withIgnition(on: boolean, extras: Map<number, number | bigint> = new Map()): Map<number, number | bigint> {
  return new Map([[IO.IGNITION, on ? 1 : 0], ...extras]);
}

function withOdometer(km: number): Map<number, number | bigint> {
  return new Map([[IO.TOTAL_ODOMETER, km * 1000]]);
}

// ── Setup ─────────────────────────────────────────────────────────────────────
let eventStore: MockEventStore;
let supabase:   MockSupabaseClient;

beforeEach(() => {
  eventStore = new MockEventStore();
  supabase   = new MockSupabaseClient();
  // Re-register device (clears stale state between tests)
  registerDevice(IMEI, VEHICLE_ID, TENANT_ID);
});

// ── Device registration ───────────────────────────────────────────────────────
describe('Device registration', () => {
  it('registers device and initialises with ignition off', () => {
    const state = getDeviceState(IMEI);
    expect(state).toBeDefined();
    expect(state!.ignitionOn).toBe(false);
    expect(state!.vehicleId).toBe(VEHICLE_ID);
    expect(state!.tenantId).toBe(TENANT_ID);
  });

  it('drops records from unregistered IMEI without throwing', async () => {
    const record = makeRecord();
    await expect(
      handleAVLRecord(record, 'unknown-imei', eventStore as any, supabase as any)
    ).resolves.toBeUndefined();
    expect(eventStore.events.length).toBe(0);
  });
});

// ── GPS position events ───────────────────────────────────────────────────────
describe('GPS position events', () => {
  it('emits GPSPositionReceived for every record', async () => {
    await handleAVLRecord(makeRecord(), IMEI, eventStore as any, supabase as any);
    expect(eventStore.hasEventType('GPSPositionReceived')).toBe(true);
  });

  it('encodes correct lat/lng in GPS event payload', async () => {
    const record = makeRecord({ lat: 33.5731234, lng: -7.5898567 });
    await handleAVLRecord(record, IMEI, eventStore as any, supabase as any);
    const evt = eventStore.lastOfType('GPSPositionReceived');
    expect(evt).toBeDefined();
    const p = evt!.payload as any;
    expect(p.lat).toBeCloseTo(33.5731234, 5);
    expect(p.lng).toBeCloseTo(-7.5898567, 5);
  });

  it('encodes correct speed in GPS event payload', async () => {
    const record = makeRecord({ speed: 95 });
    await handleAVLRecord(record, IMEI, eventStore as any, supabase as any);
    const evt = eventStore.lastOfType('GPSPositionReceived');
    expect((evt!.payload as any).speedKmh).toBe(95);
  });

  it('upserts vehicle_positions on every record', async () => {
    await handleAVLRecord(makeRecord(), IMEI, eventStore as any, supabase as any);
    expect(supabase.countCallsTo('vehicle_positions', 'upsert')).toBeGreaterThanOrEqual(1);
  });

  it('sets correct vehicle_id in vehicle_positions upsert', async () => {
    await handleAVLRecord(makeRecord(), IMEI, eventStore as any, supabase as any);
    const call = supabase.lastCallTo('vehicle_positions');
    expect(call).toBeDefined();
    const data = Array.isArray(call!.data) ? call!.data[0] : call!.data;
    expect((data as any).vehicle_id).toBe(VEHICLE_ID);
  });

  it('updates vehicle odometer and last_seen_at', async () => {
    const ios = withOdometer(42_500);
    await handleAVLRecord(makeRecord({ ios }), IMEI, eventStore as any, supabase as any);
    expect(supabase.countCallsTo('vehicles', 'update')).toBeGreaterThanOrEqual(1);
  });
});

// ── Ignition ON ───────────────────────────────────────────────────────────────
describe('Ignition ON transition', () => {
  it('emits IgnitionTurnedOn when ignition transitions from off to on', async () => {
    const ios = withIgnition(true, withOdometer(42_500));
    await handleAVLRecord(makeRecord({ ios }), IMEI, eventStore as any, supabase as any);
    expect(eventStore.hasEventType('IgnitionTurnedOn')).toBe(true);
  });

  it('emits TripStarted on first ignition ON', async () => {
    const ios = withIgnition(true, withOdometer(42_500));
    await handleAVLRecord(makeRecord({ ios }), IMEI, eventStore as any, supabase as any);
    expect(eventStore.hasEventType('TripStarted')).toBe(true);
  });

  it('does NOT emit IgnitionTurnedOn if ignition was already on', async () => {
    const ios = withIgnition(true, withOdometer(42_500));
    // First ping turns ignition on
    await handleAVLRecord(makeRecord({ ios }), IMEI, eventStore as any, supabase as any);
    // Second ping with ignition still on
    await handleAVLRecord(makeRecord({ ios }), IMEI, eventStore as any, supabase as any);
    expect(eventStore.countOfType('IgnitionTurnedOn')).toBe(1);
  });

  it('stores trip start odometer in device state', async () => {
    const ios = withIgnition(true, withOdometer(42_500));
    await handleAVLRecord(makeRecord({ ios }), IMEI, eventStore as any, supabase as any);
    const state = getDeviceState(IMEI)!;
    expect(state.tripStartOdometer).toBe(42_500);
  });

  it('stores trip start coordinates', async () => {
    const ios = withIgnition(true, withOdometer(42_500));
    await handleAVLRecord(makeRecord({ lat: 33.5731, lng: -7.5898, ios }), IMEI, eventStore as any, supabase as any);
    const state = getDeviceState(IMEI)!;
    expect(state.tripStartLat).toBeCloseTo(33.5731, 4);
    expect(state.tripStartLng).toBeCloseTo(-7.5898, 4);
  });
});

// ── Ignition OFF / trip completion ────────────────────────────────────────────
describe('Ignition OFF and trip completion', () => {
  async function startTrip(odometerKm = 42_500): Promise<void> {
    const ios = withIgnition(true, withOdometer(odometerKm));
    await handleAVLRecord(
      makeRecord({ timestamp: new Date('2026-03-27T09:00:00Z'), ios }),
      IMEI, eventStore as any, supabase as any
    );
  }

  it('emits IgnitionTurnedOff when ignition transitions from on to off', async () => {
    await startTrip(42_500);
    const offIOs = withIgnition(false, withOdometer(42_510));
    await handleAVLRecord(
      makeRecord({ timestamp: new Date('2026-03-27T09:10:00Z'), ios: offIOs }),
      IMEI, eventStore as any, supabase as any
    );
    expect(eventStore.hasEventType('IgnitionTurnedOff')).toBe(true);
  });

  it('emits TripEnded when ignition turns off after trip', async () => {
    await startTrip(42_500);
    const offIOs = withIgnition(false, withOdometer(42_510));
    await handleAVLRecord(
      makeRecord({ timestamp: new Date('2026-03-27T09:10:00Z'), ios: offIOs }),
      IMEI, eventStore as any, supabase as any
    );
    expect(eventStore.hasEventType('TripEnded')).toBe(true);
  });

  it('emits TripSummaryGenerated with correct distance', async () => {
    await startTrip(42_500);
    const offIOs = withIgnition(false, withOdometer(42_510));
    await handleAVLRecord(
      makeRecord({ timestamp: new Date('2026-03-27T09:10:00Z'), ios: offIOs }),
      IMEI, eventStore as any, supabase as any
    );
    const summary = eventStore.lastOfType('TripSummaryGenerated');
    expect(summary).toBeDefined();
    expect((summary!.payload as any).distanceKm).toBeCloseTo(10, 1);
  });

  it('TripSummaryGenerated carries correct duration', async () => {
    await startTrip(42_500);
    const offIOs = withIgnition(false, withOdometer(42_510));
    await handleAVLRecord(
      makeRecord({ timestamp: new Date('2026-03-27T09:15:00Z'), ios: offIOs }),
      IMEI, eventStore as any, supabase as any
    );
    const summary = eventStore.lastOfType('TripSummaryGenerated');
    expect((summary!.payload as any).durationMinutes).toBe(15);
  });

  it('TripEnded aggregateId matches TripStarted aggregateId', async () => {
    await startTrip(42_500);
    const offIOs = withIgnition(false, withOdometer(42_510));
    await handleAVLRecord(
      makeRecord({ timestamp: new Date('2026-03-27T09:10:00Z'), ios: offIOs }),
      IMEI, eventStore as any, supabase as any
    );
    const started = eventStore.ofType('TripStarted')[0]!;
    const ended   = eventStore.ofType('TripEnded')[0]!;
    expect(ended.aggregateId).toBe(started.aggregateId);
  });

  it('inserts row into trips table after trip ends', async () => {
    await startTrip(42_500);
    const offIOs = withIgnition(false, withOdometer(42_515));
    await handleAVLRecord(
      makeRecord({ timestamp: new Date('2026-03-27T09:12:00Z'), ios: offIOs }),
      IMEI, eventStore as any, supabase as any
    );
    expect(supabase.countCallsTo('trips', 'insert')).toBe(1);
  });

  it('resets open trip state after ignition off', async () => {
    await startTrip(42_500);
    const offIOs = withIgnition(false, withOdometer(42_510));
    await handleAVLRecord(
      makeRecord({ timestamp: new Date('2026-03-27T09:10:00Z'), ios: offIOs }),
      IMEI, eventStore as any, supabase as any
    );
    const state = getDeviceState(IMEI)!;
    expect(state.currentTripId).toBeUndefined();
    expect(state.ignitionOn).toBe(false);
  });

  it('does NOT emit TripEnded when ignition turns off without prior ON', async () => {
    // Start with ignition already off, turn it off again — no-op
    const offIOs = withIgnition(false, withOdometer(42_500));
    await handleAVLRecord(makeRecord({ ios: offIOs }), IMEI, eventStore as any, supabase as any);
    expect(eventStore.hasEventType('TripEnded')).toBe(false);
  });
});

// ── Multi-record trip with speed tracking ─────────────────────────────────────
describe('Speed tracking during trip', () => {
  it('computes average speed over intermediate pings', async () => {
    const t0 = new Date('2026-03-27T09:00:00Z');
    // Ignition on
    await handleAVLRecord(
      makeRecord({ timestamp: t0, ios: withIgnition(true, withOdometer(0)) }),
      IMEI, eventStore as any, supabase as any
    );
    // 3 driving pings at different speeds
    for (const [i, spd] of [[1, 60], [2, 80], [3, 70]] as [number, number][]) {
      await handleAVLRecord(
        makeRecord({
          timestamp: new Date(t0.getTime() + i * 15_000),
          speed: spd,
          ios: new Map([[IO.IGNITION, 1], [IO.TOTAL_ODOMETER, i * 250_000]]),
        }),
        IMEI, eventStore as any, supabase as any
      );
    }
    // Ignition off
    await handleAVLRecord(
      makeRecord({
        timestamp: new Date(t0.getTime() + 4 * 15_000),
        ios: withIgnition(false, withOdometer(1_000)),
      }),
      IMEI, eventStore as any, supabase as any
    );
    const summary = eventStore.lastOfType('TripSummaryGenerated');
    expect(summary).toBeDefined();
    const p = summary!.payload as any;
    expect(p.avgSpeedKmh).toBeGreaterThan(0);
    expect(p.maxSpeedKmh).toBe(80);
  });
});

// ── DTC fault detection ───────────────────────────────────────────────────────
describe('DTC fault detection', () => {
  it('emits EngineFaultDetected when FAULT_CODE_1 is non-zero', async () => {
    const ios = new Map<number, number | bigint>([
      [IO.IGNITION, 1],
      [IO.FAULT_CODE_1, 0x0420],
      [IO.TOTAL_ODOMETER, 42_500_000],
    ]);
    await handleAVLRecord(makeRecord({ ios }), IMEI, eventStore as any, supabase as any);
    expect(eventStore.hasEventType('EngineFaultDetected')).toBe(true);
  });

  it('EngineFaultDetected payload carries DTC code string', async () => {
    const ios = new Map<number, number | bigint>([
      [IO.FAULT_CODE_1, 0x0420],
    ]);
    await handleAVLRecord(makeRecord({ ios }), IMEI, eventStore as any, supabase as any);
    const evt = eventStore.lastOfType('EngineFaultDetected');
    expect(evt).toBeDefined();
    expect(String((evt!.payload as any).dtcCode)).toBe(String(0x0420));
  });

  it('does NOT emit EngineFaultDetected when fault code is 0', async () => {
    const ios = new Map<number, number | bigint>([[IO.FAULT_CODE_1, 0]]);
    await handleAVLRecord(makeRecord({ ios }), IMEI, eventStore as any, supabase as any);
    expect(eventStore.hasEventType('EngineFaultDetected')).toBe(false);
  });

  it('does NOT emit EngineFaultDetected when no fault IO present', async () => {
    await handleAVLRecord(makeRecord(), IMEI, eventStore as any, supabase as any);
    expect(eventStore.hasEventType('EngineFaultDetected')).toBe(false);
  });
});

// ── Speed threshold ───────────────────────────────────────────────────────────
describe('Speed threshold events', () => {
  it('emits SpeedThresholdExceeded when speed > 120 km/h', async () => {
    await handleAVLRecord(makeRecord({ speed: 145 }), IMEI, eventStore as any, supabase as any);
    expect(eventStore.hasEventType('SpeedThresholdExceeded')).toBe(true);
  });

  it('SpeedThresholdExceeded payload contains actual speed', async () => {
    await handleAVLRecord(makeRecord({ speed: 145 }), IMEI, eventStore as any, supabase as any);
    const evt = eventStore.lastOfType('SpeedThresholdExceeded');
    expect((evt!.payload as any).speedKmh).toBe(145);
    expect((evt!.payload as any).thresholdKmh).toBe(120);
  });

  it('does NOT emit SpeedThresholdExceeded at exactly 120 km/h', async () => {
    await handleAVLRecord(makeRecord({ speed: 120 }), IMEI, eventStore as any, supabase as any);
    expect(eventStore.hasEventType('SpeedThresholdExceeded')).toBe(false);
  });

  it('does NOT emit SpeedThresholdExceeded below 120 km/h', async () => {
    await handleAVLRecord(makeRecord({ speed: 90 }), IMEI, eventStore as any, supabase as any);
    expect(eventStore.hasEventType('SpeedThresholdExceeded')).toBe(false);
  });
});

// ── Multiple sequential trips ─────────────────────────────────────────────────
describe('Multiple sequential trips', () => {
  it('handles two complete ignition cycles', async () => {
    // Trip 1
    await handleAVLRecord(
      makeRecord({ timestamp: new Date('2026-03-27T09:00:00Z'), ios: withIgnition(true, withOdometer(42_000)) }),
      IMEI, eventStore as any, supabase as any
    );
    await handleAVLRecord(
      makeRecord({ timestamp: new Date('2026-03-27T09:20:00Z'), ios: withIgnition(false, withOdometer(42_020)) }),
      IMEI, eventStore as any, supabase as any
    );

    const eventStore2 = new MockEventStore();
    const supabase2   = new MockSupabaseClient();
    registerDevice(IMEI, VEHICLE_ID, TENANT_ID);

    // Trip 2
    await handleAVLRecord(
      makeRecord({ timestamp: new Date('2026-03-27T10:00:00Z'), ios: withIgnition(true, withOdometer(42_020)) }),
      IMEI, eventStore2 as any, supabase2 as any
    );
    await handleAVLRecord(
      makeRecord({ timestamp: new Date('2026-03-27T10:30:00Z'), ios: withIgnition(false, withOdometer(42_055)) }),
      IMEI, eventStore2 as any, supabase2 as any
    );

    expect(eventStore.countOfType('TripStarted')).toBe(1);
    expect(eventStore2.countOfType('TripStarted')).toBe(1);
    expect(eventStore2.countOfType('TripEnded')).toBe(1);
  });

  it('each trip gets a unique trip ID', async () => {
    // Trip 1
    await handleAVLRecord(
      makeRecord({ timestamp: new Date('2026-03-27T09:00:00Z'), ios: withIgnition(true, withOdometer(0)) }),
      IMEI, eventStore as any, supabase as any
    );
    const tripId1 = eventStore.lastOfType('TripStarted')!.aggregateId;

    await handleAVLRecord(
      makeRecord({ timestamp: new Date('2026-03-27T09:10:00Z'), ios: withIgnition(false, withOdometer(10)) }),
      IMEI, eventStore as any, supabase as any
    );

    // Trip 2 — re-register to reset state
    registerDevice(IMEI, VEHICLE_ID, TENANT_ID);
    await handleAVLRecord(
      makeRecord({ timestamp: new Date('2026-03-27T10:00:00Z'), ios: withIgnition(true, withOdometer(10)) }),
      IMEI, eventStore as any, supabase as any
    );
    const tripId2 = eventStore.lastOfType('TripStarted')!.aggregateId;

    expect(tripId1).not.toBe(tripId2);
  });
});
