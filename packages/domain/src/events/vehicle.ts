import { DomainEvent } from './base.js';

export type VehicleRegistered = DomainEvent<{
  plate: string;
  make: string;
  model: string;
  year: number;
  fuelType: 'petrol' | 'diesel' | 'hybrid' | 'electric';
  color: string;
}>;

export type VehicleStatusChanged = DomainEvent<{
  previousStatus: VehicleStatus;
  newStatus: VehicleStatus;
  reason?: string;
}>;

export type OBDDeviceAssigned = DomainEvent<{
  deviceId: string;
  deviceSerial: string;
  assignedBy: string;
}>;

export type OBDDeviceUnassigned = DomainEvent<{
  deviceId: string;
  reason?: string;
}>;

export type MaintenanceScheduled = DomainEvent<{
  reason: string;
  scheduledDate: string;
  faultCode?: string;
}>;

export type DocumentExpiringSoon = DomainEvent<{
  documentType: 'insurance' | 'registration' | 'technical_inspection';
  expiresAt: string;
  daysUntilExpiry: number;
}>;

export type VehicleStatus = 'available' | 'rented' | 'maintenance' | 'inactive';
