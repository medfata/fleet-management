import {
  AggregateRoot,
  createEvent,
  VehicleRegistered,
  VehicleStatusChanged,
  OBDDeviceAssigned,
  OBDDeviceUnassigned,
  VehicleStatus,
} from '@fleet/domain';
import { randomUUID } from 'crypto';

export class Vehicle extends AggregateRoot {
  plate!: string;
  make!: string;
  model!: string;
  year!: number;
  status!: VehicleStatus;
  obdDeviceId?: string;

  static register(params: {
    plate: string;
    make: string;
    model: string;
    year: number;
    fuelType: 'petrol' | 'diesel' | 'hybrid' | 'electric';
    color: string;
    tenantId: string;
    vehicleId?: string;
  }): Vehicle {
    const id = params.vehicleId ?? randomUUID();
    const vehicle = new Vehicle(id, params.tenantId);

    vehicle.apply(createEvent<VehicleRegistered['payload']>({
      type: 'VehicleRegistered',
      aggregateId: id,
      aggregateType: 'Vehicle',
      tenantId: params.tenantId,
      version: 1,
      payload: {
        plate: params.plate,
        make: params.make,
        model: params.model,
        year: params.year,
        fuelType: params.fuelType,
        color: params.color,
      },
    }));
    return vehicle;
  }

  assignOBDDevice(deviceId: string, deviceSerial: string, assignedBy: string): void {
    if (this.obdDeviceId) {
      throw new Error('Vehicle already has an OBD device assigned');
    }
    this.apply(createEvent<OBDDeviceAssigned['payload']>({
      type: 'OBDDeviceAssigned',
      aggregateId: this.id,
      aggregateType: 'Vehicle',
      tenantId: this.tenantId,
      version: this.version + 1,
      payload: { deviceId, deviceSerial, assignedBy },
    }));
  }

  unassignOBDDevice(reason?: string): void {
    if (!this.obdDeviceId) throw new Error('No OBD device assigned');
    this.apply(createEvent<OBDDeviceUnassigned['payload']>({
      type: 'OBDDeviceUnassigned',
      aggregateId: this.id,
      aggregateType: 'Vehicle',
      tenantId: this.tenantId,
      version: this.version + 1,
      payload: { deviceId: this.obdDeviceId, reason },
    }));
  }

  changeStatus(newStatus: VehicleStatus, reason?: string): void {
    if (this.status === newStatus) return;
    this.apply(createEvent<VehicleStatusChanged['payload']>({
      type: 'VehicleStatusChanged',
      aggregateId: this.id,
      aggregateType: 'Vehicle',
      tenantId: this.tenantId,
      version: this.version + 1,
      payload: { previousStatus: this.status, newStatus, reason },
    }));
  }

  protected when(event: { type: string; payload: unknown }): void {
    const p = event.payload as Record<string, unknown>;
    switch (event.type) {
      case 'VehicleRegistered':
        this.plate = p.plate as string;
        this.make = p.make as string;
        this.model = p.model as string;
        this.year = p.year as number;
        this.status = 'available';
        break;
      case 'VehicleStatusChanged':
        this.status = p.newStatus as VehicleStatus;
        break;
      case 'OBDDeviceAssigned':
        this.obdDeviceId = p.deviceId as string;
        break;
      case 'OBDDeviceUnassigned':
        this.obdDeviceId = undefined;
        break;
    }
  }
}
