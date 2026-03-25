import { DomainEvent } from './base.js';

export type GPSPositionReceived = DomainEvent<{
  vehicleId: string;
  lat: number;
  lng: number;
  speedKmh: number;
  heading: number;
  altitudeM: number;
  satelliteCount: number;
  odometerKm: number;
  deviceTimestamp: string;
}>;

export type IgnitionTurnedOn = DomainEvent<{
  vehicleId: string;
  lat: number;
  lng: number;
  odometerKm: number;
}>;

export type IgnitionTurnedOff = DomainEvent<{
  vehicleId: string;
  lat: number;
  lng: number;
  odometerKm: number;
}>;

export type FuelLevelChanged = DomainEvent<{
  vehicleId: string;
  previousLevelPct: number;
  newLevelPct: number;
  odometerKm: number;
}>;

export type EngineFaultDetected = DomainEvent<{
  vehicleId: string;
  dtcCode: string;
  description: string;
  severity: 'info' | 'warning' | 'critical';
  odometerKm: number;
}>;

export type EngineFaultCleared = DomainEvent<{
  vehicleId: string;
  dtcCode: string;
}>;

export type SpeedThresholdExceeded = DomainEvent<{
  vehicleId: string;
  speedKmh: number;
  thresholdKmh: number;
  lat: number;
  lng: number;
}>;

export type TripStarted = DomainEvent<{
  vehicleId: string;
  startLat: number;
  startLng: number;
  startOdometerKm: number;
}>;

export type TripEnded = DomainEvent<{
  vehicleId: string;
  endLat: number;
  endLng: number;
  endOdometerKm: number;
}>;

export type TripSummaryGenerated = DomainEvent<{
  tripId: string;
  vehicleId: string;
  startedAt: string;
  endedAt: string;
  distanceKm: number;
  durationMinutes: number;
  avgSpeedKmh: number;
  maxSpeedKmh: number;
  fuelUsedL?: number;
}>;
