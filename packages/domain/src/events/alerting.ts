import { DomainEvent } from './base.js';

export type AlertType =
  | 'geofence_breach'
  | 'speed_exceeded'
  | 'engine_fault'
  | 'ignition_outside_hours'
  | 'low_fuel'
  | 'document_expiry'
  | 'reservation_overdue';

export type AlertSeverity = 'info' | 'warning' | 'critical';

export type AlertTriggered = DomainEvent<{
  alertType: AlertType;
  severity: AlertSeverity;
  vehicleId?: string;
  message: string;
  data: Record<string, unknown>;
}>;

export type AlertAcknowledged = DomainEvent<{
  acknowledgedBy: string;
  note?: string;
}>;

export type AlertResolved = DomainEvent<{
  resolvedBy: string;
  resolution: string;
}>;
