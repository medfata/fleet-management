export type VehicleStatus = 'available' | 'rented' | 'maintenance' | 'inactive';

export const VEHICLE_STATUS_LABELS: Record<VehicleStatus, string> = {
  available: 'Available',
  rented: 'Rented',
  maintenance: 'Maintenance',
  inactive: 'Inactive',
};

export const VEHICLE_STATUS_COLORS: Record<VehicleStatus, string> = {
  available: 'green',
  rented: 'blue',
  maintenance: 'yellow',
  inactive: 'gray',
};
