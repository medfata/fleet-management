/**
 * Integration tests — Full TCP packet pipeline
 *
 * Starts a real TCP server (createIngestionServer) with mock dependencies,
 * connects a VirtualOBD device, and validates events and DB writes end-to-end.
 *
 * Pipeline under test:
 *   VirtualOBD TCP client
 *     → [binary Codec 8 frame over loopback TCP]
 *     → createIngestionServer
 *     → parseTeltonikaFrame
 *     → handleAVLRecord
 *     → MockEventStore  (assert domain events)
 *     → MockSupabaseClient (assert DB writes)
 */

import net from 'net';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createIngestionServer }  from '../../src/tcp-server.js';
import { MockEventStore }         from '../mocks/event-store.mock.js';
import { MockSupabaseClient }     from '../mocks/supabase.mock.js';
import { VirtualOBD }             from '../simulator/virtual-obd.js';
import {
  scenarioNormalTrip,
  scenarioSpeedViolation,
  scenarioEngineFault,
  scenarioIgnitionCycle,
  scenarioGPSOnly,
  DEVICES,
} from '../fixtures/obd-scenarios.js';
import {
  buildCodec8Frame,
  buildIMEIFrame,
  ignitionIO,
  odometerIO,
  fuelIO,
  rpmIO,
} from '../simulator/codec8-builder.js';

// ── Server / client lifecycle helpers ────────────────────────────────────────
const TEST_PORT = 15_050; // offset from production port to avoid conflicts

function startServer(
  eventStore: MockEventStore,
  supabase:   MockSupabaseClient,
  knownImei = DEVICES.DEVICE_1.imei,
): net.Server {
  const server = createIngestionServer({
    supabase: supabase as any,
    eventStore: eventStore as any,
    deviceLookup: async (imei) => {
      if (imei === knownImei) {
        return { vehicleId: DEVICES.DEVICE_1.vehicleId, tenantId: DEVICES.DEVICE_1.tenantId };
      }
      return null;
    },
  });
  server.listen(TEST_PORT);
  return server;
}

async function stopServer(server: net.Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

function makeOBD(imei = DEVICES.DEVICE_1.imei): VirtualOBD {
  return new VirtualOBD({ host: '127.0.0.1', port: TEST_PORT, imei, ackTimeout: 4000 });
}

// ── Test state ────────────────────────────────────────────────────────────────
let server:     net.Server;
let eventStore: MockEventStore;
let supabase:   MockSupabaseClient;

beforeEach(() => {
  eventStore = new MockEventStore();
  supabase   = new MockSupabaseClient();
  server     = startServer(eventStore, supabase);
});

afterEach(async () => {
  await stopServer(server);
});

// ── IMEI handshake ─────────────────────────────────────────────────────────────
describe('IMEI handshake', () => {
  it('accepts a known device IMEI and responds with 0x01', async () => {
    const obd = makeOBD();
    await obd.connect();
    const accepted = await obd.sendIMEI();
    expect(accepted).toBe(true);
    obd.disconnect();
  });

  it('rejects an unknown IMEI (device closes connection)', async () => {
    const obd = new VirtualOBD({
      host: '127.0.0.1',
      port: TEST_PORT,
      imei: DEVICES.DEVICE_UNKNOWN.imei,
      ackTimeout: 4000,
    });
    await obd.connect();
    const accepted = await obd.sendIMEI();
    expect(accepted).toBe(false);
    obd.disconnect();
  });

  it('accepts second connection after rejecting first', async () => {
    // Unknown device
    const bad = new VirtualOBD({
      host: '127.0.0.1', port: TEST_PORT,
      imei: DEVICES.DEVICE_UNKNOWN.imei, ackTimeout: 4000,
    });
    await bad.connect();
    await bad.sendIMEI();
    bad.disconnect();

    // Known device connects successfully
    const good = makeOBD();
    await good.connect();
    const accepted = await good.sendIMEI();
    expect(accepted).toBe(true);
    good.disconnect();
  });
});

// ── GPS position pipeline ──────────────────────────────────────────────────────
describe('GPS position pipeline', () => {
  it('emits GPSPositionReceived for each AVL record', async () => {
    const obd = makeOBD();
    await obd.connect();
    await obd.sendIMEI();

    const records = scenarioGPSOnly();
    const result  = await obd.sendRecords(records);

    expect(result.acknowledged).toBe(records.length);
    expect(eventStore.countOfType('GPSPositionReceived')).toBe(records.length);
    obd.disconnect();
  });

  it('server ACKs correct record count', async () => {
    const obd  = makeOBD();
    await obd.connect();
    await obd.sendIMEI();

    const records = scenarioNormalTrip();
    const result  = await obd.sendRecords(records);

    expect(result.sent).toBe(records.length);
    expect(result.acknowledged).toBe(records.length);
    obd.disconnect();
  });

  it('upserts vehicle_positions for each record', async () => {
    const obd = makeOBD();
    await obd.connect();
    await obd.sendIMEI();

    const records = scenarioGPSOnly();
    await obd.sendRecords(records);

    expect(supabase.countCallsTo('vehicle_positions', 'upsert')).toBeGreaterThanOrEqual(records.length);
    obd.disconnect();
  });

  it('correct vehicle_id in position upsert', async () => {
    const obd = makeOBD();
    await obd.connect();
    await obd.sendIMEI();
    await obd.sendRecords(scenarioGPSOnly());

    const call = supabase.lastCallTo('vehicle_positions');
    expect(call).toBeDefined();
    const row = Array.isArray(call!.data) ? call!.data[0] : call!.data;
    expect((row as any).vehicle_id).toBe(DEVICES.DEVICE_1.vehicleId);
    obd.disconnect();
  });
});

// ── Trip detection ─────────────────────────────────────────────────────────────
describe('Trip detection (ignition → TripStarted/Ended)', () => {
  it('emits TripStarted on ignition ON record', async () => {
    const obd = makeOBD();
    await obd.connect();
    await obd.sendIMEI();
    await obd.sendRecords(scenarioNormalTrip());

    expect(eventStore.hasEventType('TripStarted')).toBe(true);
    obd.disconnect();
  });

  it('emits TripEnded on ignition OFF record', async () => {
    const obd = makeOBD();
    await obd.connect();
    await obd.sendIMEI();
    await obd.sendRecords(scenarioNormalTrip());

    expect(eventStore.hasEventType('TripEnded')).toBe(true);
    obd.disconnect();
  });

  it('TripSummaryGenerated carries non-zero distance', async () => {
    const obd = makeOBD();
    await obd.connect();
    await obd.sendIMEI();
    await obd.sendRecords(scenarioNormalTrip());

    const summary = eventStore.lastOfType('TripSummaryGenerated');
    expect(summary).toBeDefined();
    expect((summary!.payload as any).distanceKm).toBeGreaterThan(0);
    obd.disconnect();
  });

  it('inserts trip row into DB', async () => {
    const obd = makeOBD();
    await obd.connect();
    await obd.sendIMEI();
    await obd.sendRecords(scenarioNormalTrip());

    expect(supabase.countCallsTo('trips', 'insert')).toBeGreaterThanOrEqual(1);
    obd.disconnect();
  });

  it('ignition cycle (parked, no movement) starts and ends trip', async () => {
    const obd = makeOBD();
    await obd.connect();
    await obd.sendIMEI();
    await obd.sendRecords(scenarioIgnitionCycle());

    expect(eventStore.hasEventType('TripStarted')).toBe(true);
    expect(eventStore.hasEventType('TripEnded')).toBe(true);
    obd.disconnect();
  });
});

// ── Speed violation ────────────────────────────────────────────────────────────
describe('Speed violation detection', () => {
  it('emits SpeedThresholdExceeded when vehicle exceeds 120 km/h', async () => {
    const obd = makeOBD();
    await obd.connect();
    await obd.sendIMEI();
    await obd.sendRecords(scenarioSpeedViolation());

    expect(eventStore.hasEventType('SpeedThresholdExceeded')).toBe(true);
    obd.disconnect();
  });

  it('does NOT emit SpeedThresholdExceeded for normal-speed trip', async () => {
    const obd = makeOBD();
    await obd.connect();
    await obd.sendIMEI();
    await obd.sendRecords(scenarioNormalTrip()); // 65 km/h

    expect(eventStore.hasEventType('SpeedThresholdExceeded')).toBe(false);
    obd.disconnect();
  });
});

// ── Engine fault detection ─────────────────────────────────────────────────────
describe('Engine fault / DTC detection', () => {
  it('emits EngineFaultDetected when DTC code present in frame', async () => {
    const obd = makeOBD();
    await obd.connect();
    await obd.sendIMEI();
    await obd.sendRecords(scenarioEngineFault());

    expect(eventStore.hasEventType('EngineFaultDetected')).toBe(true);
    obd.disconnect();
  });

  it('EngineFaultDetected payload has correct DTC code (P0420 = 0x0420)', async () => {
    const obd = makeOBD();
    await obd.connect();
    await obd.sendIMEI();
    await obd.sendRecords(scenarioEngineFault());

    const evt = eventStore.lastOfType('EngineFaultDetected');
    expect(evt).toBeDefined();
    expect(Number((evt!.payload as any).dtcCode)).toBe(0x0420);
    obd.disconnect();
  });
});

// ── Multi-frame session ────────────────────────────────────────────────────────
describe('Multi-frame session', () => {
  it('handles two sequential sendRecords calls within one session', async () => {
    const obd = makeOBD();
    await obd.connect();
    await obd.sendIMEI();

    // First frame: GPS-only
    const r1 = await obd.sendRecords(scenarioGPSOnly());
    expect(r1.acknowledged).toBe(r1.sent);

    // Second frame: normal trip
    const r2 = await obd.sendRecords(scenarioNormalTrip());
    expect(r2.acknowledged).toBe(r2.sent);

    expect(eventStore.countOfType('GPSPositionReceived')).toBeGreaterThan(1);
    obd.disconnect();
  });

  it('total GPS events equals sum of records sent across frames', async () => {
    const gpsRecords  = scenarioGPSOnly();
    const tripRecords = scenarioNormalTrip();

    const obd = makeOBD();
    await obd.connect();
    await obd.sendIMEI();
    await obd.sendRecords(gpsRecords);
    await obd.sendRecords(tripRecords);

    const expectedTotal = gpsRecords.length + tripRecords.length;
    expect(eventStore.countOfType('GPSPositionReceived')).toBe(expectedTotal);
    obd.disconnect();
  });
});

// ── Frame-level edge cases ─────────────────────────────────────────────────────
describe('Frame-level edge cases', () => {
  it('a single record frame is accepted and ACKed with count 1', async () => {
    const obd = makeOBD();
    await obd.connect();
    await obd.sendIMEI();

    const record = [{
      timestamp: new Date('2026-03-27T12:00:00Z'),
      lat: 33.5731, lng: -7.5898,
      speed: 0, altitude: 50, satellites: 9,
      ioElements: [ignitionIO(false), odometerIO(1000), fuelIO(80), rpmIO(0)],
    }];

    const result = await obd.sendRecords(record);
    expect(result.acknowledged).toBe(1);
    obd.disconnect();
  });

  it('a 10-record batched frame is fully ACKed', async () => {
    const records = Array.from({ length: 10 }, (_, i) => ({
      timestamp: new Date(Date.now() + i * 10_000),
      lat: 33.5731 + i * 0.001,
      lng: -7.5898 + i * 0.001,
      speed: 60,
      ioElements: [ignitionIO(i < 9), odometerIO(1000 + i * 0.1)],
    }));

    const obd = makeOBD();
    await obd.connect();
    await obd.sendIMEI();

    const result = await obd.sendRecords(records);
    expect(result.acknowledged).toBe(10);
    expect(eventStore.countOfType('GPSPositionReceived')).toBe(10);
    obd.disconnect();
  });

  it('events carry correct tenantId', async () => {
    const obd = makeOBD();
    await obd.connect();
    await obd.sendIMEI();
    await obd.sendRecords(scenarioGPSOnly());

    const evt = eventStore.lastOfType('GPSPositionReceived')!;
    expect(evt.tenantId).toBe(DEVICES.DEVICE_1.tenantId);
    obd.disconnect();
  });
});
