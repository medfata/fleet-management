/**
 * Test fixtures — predefined OBD scenarios for Moroccan rental fleet.
 *
 * Each scenario produces a sequence of AVLRecordInput objects that
 * a VirtualOBD device will encode into real Codec 8 binary frames.
 */

import {
  buildTripRecords,
  buildFaultRecord,
  interpolateRoute,
  ROUTES,
} from '../simulator/virtual-obd.js';
import {
  ignitionIO,
  odometerIO,
  fuelIO,
  rpmIO,
  externalVoltageIO,
  speedOBDIO,
} from '../simulator/codec8-builder.js';
import type { AVLRecordInput } from '../simulator/codec8-builder.js';

// ── Test device identities ────────────────────────────────────────────────────
export const DEVICES = {
  DEVICE_1: { imei: '356307042441013', vehicleId: 'vehicle-001', tenantId: 'tenant-001' },
  DEVICE_2: { imei: '356307042441014', vehicleId: 'vehicle-002', tenantId: 'tenant-001' },
  DEVICE_UNKNOWN: { imei: '999999999999999' },  // not in DB
} as const;

// ── Scenario 1: Normal city trip (Casablanca) ─────────────────────────────────
export function scenarioNormalTrip(): AVLRecordInput[] {
  const route = interpolateRoute(
    ROUTES.CASA_TO_AIRPORT.start,
    ROUTES.CASA_TO_AIRPORT.end,
    12  // 12 position pings
  );
  return buildTripRecords({
    startTime:       new Date('2026-03-27T09:00:00Z'),
    route,
    intervalSeconds: 15,
    speedKmh:        65,
    startOdometerKm: 42_500,
    fuelStartPct:    75,
    fuelEndPct:      70,
  });
}

// ── Scenario 2: Speed violation ───────────────────────────────────────────────
export function scenarioSpeedViolation(): AVLRecordInput[] {
  const route = interpolateRoute(
    ROUTES.RABAT_TO_SALE.start,
    ROUTES.RABAT_TO_SALE.end,
    6
  );
  const records = buildTripRecords({
    startTime:       new Date('2026-03-27T14:00:00Z'),
    route,
    intervalSeconds: 10,
    speedKmh:        145,  // over the 120 km/h threshold
    startOdometerKm: 28_300,
    fuelStartPct:    60,
    fuelEndPct:      57,
  });
  return records;
}

// ── Scenario 3: Engine fault during trip ──────────────────────────────────────
export function scenarioEngineFault(): AVLRecordInput[] {
  const route = interpolateRoute(
    ROUTES.MARRAKECH_TO_AIRPORT.start,
    ROUTES.MARRAKECH_TO_AIRPORT.end,
    5
  );
  const normalRecords = buildTripRecords({
    startTime:       new Date('2026-03-27T11:00:00Z'),
    route:           route.slice(0, 3),
    intervalSeconds: 20,
    speedKmh:        40,
    startOdometerKm: 15_200,
    fuelStartPct:    45,
    fuelEndPct:      43,
  });

  // Inject fault at position 2 of the trip
  const faultRecord = buildFaultRecord(
    {
      timestamp: new Date('2026-03-27T11:00:40Z'),
      lat:       route[2]!.lat,
      lng:       route[2]!.lng,
      speed:     0,
    },
    0x0420,  // DTC: P0420 — Catalyst System Efficiency Below Threshold (Bank 1)
    [odometerIO(15_200.8)]
  );

  return [...normalRecords.slice(0, 2), faultRecord, ...normalRecords.slice(2)];
}

// ── Scenario 4: Geofence breach (vehicle leaves Rabat) ───────────────────────
export function scenarioGeofenceBreach(geofenceCenter = { lat: 34.0209, lng: -6.8413 }): AVLRecordInput[] {
  // Start inside geofence radius (1 km), then move outside
  const insidePoint  = { lat: geofenceCenter.lat + 0.004, lng: geofenceCenter.lng + 0.004 }; // ~600m away
  const outsidePoint = { lat: geofenceCenter.lat + 0.015, lng: geofenceCenter.lng + 0.015 }; // ~2.1km away

  const route = interpolateRoute(insidePoint, outsidePoint, 5);
  return buildTripRecords({
    startTime:       new Date('2026-03-27T16:00:00Z'),
    route,
    intervalSeconds: 10,
    speedKmh:        30,
    startOdometerKm: 9_800,
    fuelStartPct:    80,
    fuelEndPct:      79,
  });
}

// ── Scenario 5: Ignition on/off without movement (idle) ──────────────────────
export function scenarioIgnitionCycle(): AVLRecordInput[] {
  const position = { lat: 33.5731, lng: -7.5898 };
  const now = new Date('2026-03-27T08:00:00Z');

  return [
    // Ignition ON — parked
    {
      timestamp: new Date(now.getTime()),
      ...position,
      speed: 0,
      priority: 1,
      ioElements: [
        ignitionIO(true),
        ignitionIO(false),  // override — will be set correctly below
        odometerIO(12_000),
        fuelIO(85),
        rpmIO(850),
        externalVoltageIO(13_600),
      ],
    },
    // Running — not moving yet
    {
      timestamp: new Date(now.getTime() + 5_000),
      ...position,
      speed: 0,
      ioElements: [
        ignitionIO(true),
        odometerIO(12_000),
        fuelIO(85),
        rpmIO(900),
      ],
    },
    // Ignition OFF
    {
      timestamp: new Date(now.getTime() + 30_000),
      ...position,
      speed: 0,
      priority: 1,
      ioElements: [
        ignitionIO(false),
        odometerIO(12_000),
        fuelIO(85),
        rpmIO(0),
        externalVoltageIO(12_400),
      ],
    },
  ];
}

// ── Scenario 6: Multiple records in a single Codec 8 frame ───────────────────
export function scenarioBatchedRecords(): AVLRecordInput[] {
  // Devices can buffer up to 255 records and send them in one frame
  const route = interpolateRoute(
    { lat: 34.0209, lng: -6.8413 },
    { lat: 34.0350, lng: -6.8550 },
    8
  );
  return buildTripRecords({
    startTime:       new Date('2026-03-27T07:00:00Z'),
    route,
    intervalSeconds: 10,
    speedKmh:        50,
    startOdometerKm: 55_000,
    fuelStartPct:    92,
    fuelEndPct:      91,
  });
}

// ── Scenario 7: Low fuel ──────────────────────────────────────────────────────
export function scenarioLowFuel(): AVLRecordInput[] {
  const route = interpolateRoute(
    ROUTES.TANGIER_PORT_TO_CENTER.start,
    ROUTES.TANGIER_PORT_TO_CENTER.end,
    4
  );
  return buildTripRecords({
    startTime:       new Date('2026-03-27T19:00:00Z'),
    route,
    intervalSeconds: 15,
    speedKmh:        25,
    startOdometerKm: 73_100,
    fuelStartPct:    12,   // low fuel
    fuelEndPct:      9,
  });
}

// ── Scenario 8: GPS-only ping (no IO — minimal record) ───────────────────────
export function scenarioGPSOnly(): AVLRecordInput[] {
  return [{
    timestamp: new Date('2026-03-27T12:00:00Z'),
    lat:       33.5731,
    lng:       -7.5898,
    speed:     0,
    altitude:  50,
    satellites: 9,
    ioElements: [],
  }];
}
