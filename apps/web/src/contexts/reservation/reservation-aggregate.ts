import {
  AggregateRoot,
  createEvent,
  ReservationCreated,
  ReservationConfirmed,
  ReservationCancelled,
  VehiclePickedUp,
  VehicleReturned,
  ExcessMileageDetected,
  RentalContractGenerated,
} from '@fleet/domain';
import { randomUUID } from 'crypto';
import { differenceInDays } from 'date-fns';

export class Reservation extends AggregateRoot {
  vehicleId!: string;
  clientId!: string;
  status!: 'pending' | 'confirmed' | 'active' | 'completed' | 'cancelled';
  startDate!: string;
  endDate!: string;
  dailyRateMAD!: number;
  includedKmPerDay!: number;
  excessKmRateMAD!: number;
  pickupOdometerKm?: number;

  static create(params: {
    vehicleId: string;
    clientId: string;
    agentId: string;
    startDate: string;
    endDate: string;
    dailyRateMAD: number;
    includedKmPerDay: number;
    excessKmRateMAD: number;
    tenantId: string;
    reservationId?: string;
  }): Reservation {
    const id = params.reservationId ?? randomUUID();
    const reservation = new Reservation(id, params.tenantId);
    reservation.apply(createEvent<ReservationCreated['payload']>({
      type: 'ReservationCreated',
      aggregateId: id,
      aggregateType: 'Reservation',
      tenantId: params.tenantId,
      version: 1,
      payload: {
        vehicleId: params.vehicleId,
        clientId: params.clientId,
        agentId: params.agentId,
        startDate: params.startDate,
        endDate: params.endDate,
        dailyRateMAD: params.dailyRateMAD,
        includedKmPerDay: params.includedKmPerDay,
        excessKmRateMAD: params.excessKmRateMAD,
      },
    }));
    return reservation;
  }

  confirm(confirmedBy: string): void {
    if (this.status !== 'pending') throw new Error('Can only confirm pending reservations');
    this.apply(createEvent<ReservationConfirmed['payload']>({
      type: 'ReservationConfirmed',
      aggregateId: this.id,
      aggregateType: 'Reservation',
      tenantId: this.tenantId,
      version: this.version + 1,
      payload: { confirmedBy },
    }));
  }

  cancel(cancelledBy: string, reason: string): void {
    if (this.status === 'completed') throw new Error('Cannot cancel a completed reservation');
    this.apply(createEvent<ReservationCancelled['payload']>({
      type: 'ReservationCancelled',
      aggregateId: this.id,
      aggregateType: 'Reservation',
      tenantId: this.tenantId,
      version: this.version + 1,
      payload: { cancelledBy, reason },
    }));
  }

  recordPickup(pickupOdometerKm: number, inspectionId?: string): void {
    if (this.status === 'active') throw new Error('Already picked up');
    this.apply(createEvent<VehiclePickedUp['payload']>({
      type: 'VehiclePickedUp',
      aggregateId: this.id,
      aggregateType: 'Reservation',
      tenantId: this.tenantId,
      version: this.version + 1,
      payload: {
        vehicleId: this.vehicleId,
        clientId: this.clientId,
        pickupOdometerKm,
        inspectionId,
        actualPickupAt: new Date().toISOString(),
      },
    }));
  }

  recordReturn(returnOdometerKm: number, inspectionId?: string): RentalContractGenerated {
    if (this.status !== 'active') throw new Error('Reservation is not active');
    if (!this.pickupOdometerKm) throw new Error('Pickup odometer not recorded');

    const distanceKm = returnOdometerKm - this.pickupOdometerKm;
    const days = Math.max(1, differenceInDays(new Date(this.endDate), new Date(this.startDate)));
    const allowedKm = this.includedKmPerDay * days;
    const excessKm = Math.max(0, distanceKm - allowedKm);
    const excessChargeMAD = excessKm * this.excessKmRateMAD;
    const baseCostMAD = this.dailyRateMAD * days;
    const totalMAD = baseCostMAD + excessChargeMAD;
    const contractNumber = `CNT-${Date.now()}`;

    this.apply(createEvent<VehicleReturned['payload']>({
      type: 'VehicleReturned',
      aggregateId: this.id,
      aggregateType: 'Reservation',
      tenantId: this.tenantId,
      version: this.version + 1,
      payload: {
        vehicleId: this.vehicleId,
        returnOdometerKm,
        distanceKm,
        inspectionId,
        actualReturnAt: new Date().toISOString(),
      },
    }));

    if (excessKm > 0) {
      this.apply(createEvent<ExcessMileageDetected['payload']>({
        type: 'ExcessMileageDetected',
        aggregateId: this.id,
        aggregateType: 'Reservation',
        tenantId: this.tenantId,
        version: this.version + 1,
        payload: {
          allowedKm,
          actualKm: distanceKm,
          excessKm,
          chargeMAD: excessChargeMAD,
        },
      }));
    }

    const contractEvent = createEvent<RentalContractGenerated['payload']>({
      type: 'RentalContractGenerated',
      aggregateId: this.id,
      aggregateType: 'Reservation',
      tenantId: this.tenantId,
      version: this.version + 1,
      payload: {
        contractNumber,
        totalCostMAD: totalMAD,
        baseCostMAD,
        excessMileageCostMAD: excessChargeMAD,
      },
    });
    this.apply(contractEvent);
    return contractEvent;
  }

  protected when(event: { type: string; payload: unknown }): void {
    const p = event.payload as Record<string, unknown>;
    switch (event.type) {
      case 'ReservationCreated':
        this.vehicleId = p.vehicleId as string;
        this.clientId = p.clientId as string;
        this.startDate = p.startDate as string;
        this.endDate = p.endDate as string;
        this.dailyRateMAD = p.dailyRateMAD as number;
        this.includedKmPerDay = p.includedKmPerDay as number;
        this.excessKmRateMAD = p.excessKmRateMAD as number;
        this.status = 'pending';
        break;
      case 'ReservationConfirmed':
        this.status = 'confirmed';
        break;
      case 'ReservationCancelled':
        this.status = 'cancelled';
        break;
      case 'VehiclePickedUp':
        this.status = 'active';
        this.pickupOdometerKm = p.pickupOdometerKm as number;
        break;
      case 'VehicleReturned':
        this.status = 'completed';
        break;
    }
  }
}
