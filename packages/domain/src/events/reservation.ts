import { DomainEvent } from './base.js';

export type ReservationCreated = DomainEvent<{
  vehicleId: string;
  clientId: string;
  agentId: string;
  startDate: string;
  endDate: string;
  dailyRateMAD: number;
  includedKmPerDay: number;
  excessKmRateMAD: number;
}>;

export type ReservationConfirmed = DomainEvent<{
  confirmedBy: string;
}>;

export type ReservationCancelled = DomainEvent<{
  cancelledBy: string;
  reason: string;
}>;

export type VehiclePickedUp = DomainEvent<{
  vehicleId: string;
  clientId: string;
  pickupOdometerKm: number;
  inspectionId?: string;
  actualPickupAt: string;
}>;

export type VehicleReturned = DomainEvent<{
  vehicleId: string;
  returnOdometerKm: number;
  distanceKm: number;
  inspectionId?: string;
  actualReturnAt: string;
}>;

export type ExcessMileageDetected = DomainEvent<{
  allowedKm: number;
  actualKm: number;
  excessKm: number;
  chargeMAD: number;
}>;

export type RentalContractGenerated = DomainEvent<{
  contractNumber: string;
  totalCostMAD: number;
  baseCostMAD: number;
  excessMileageCostMAD: number;
  fileUrl?: string;
}>;
