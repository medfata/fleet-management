import { SupabaseClient } from '@supabase/supabase-js';
import { StoredEvent, Projection } from '@fleet/event-store';

export function buildVehicleProjections(supabase: SupabaseClient): Projection[] {
  return [
    {
      name: 'vehicles-projection',
      eventTypes: ['VehicleRegistered', 'VehicleStatusChanged', 'OBDDeviceAssigned', 'OBDDeviceUnassigned'],
      handler: async (event: StoredEvent) => {
        const p = event.payload;
        const now = new Date().toISOString();
        switch (event.event_type) {
          case 'VehicleRegistered':
            await supabase.from('vehicles').upsert({
              id: event.stream_id,
              tenant_id: event.tenant_id,
              plate: p.plate,
              make: p.make,
              model: p.model,
              year: p.year,
              fuel_type: p.fuelType,
              color: p.color,
              status: 'available',
              odometer_km: 0,
            });
            // Increment tenant vehicle count
            await supabase.rpc('increment_vehicle_count', { p_tenant_id: event.tenant_id });
            break;
          case 'VehicleStatusChanged':
            await supabase.from('vehicles')
              .update({ status: p.newStatus, updated_at: now })
              .eq('id', event.stream_id);
            break;
          case 'OBDDeviceAssigned':
            await supabase.from('vehicles')
              .update({ obd_device_id: p.deviceId, updated_at: now })
              .eq('id', event.stream_id);
            await supabase.from('obd_devices')
              .update({ vehicle_id: event.stream_id, status: 'assigned' })
              .eq('id', p.deviceId as string);
            break;
          case 'OBDDeviceUnassigned':
            await supabase.from('vehicles')
              .update({ obd_device_id: null, updated_at: now })
              .eq('id', event.stream_id);
            await supabase.from('obd_devices')
              .update({ vehicle_id: null, status: 'available' })
              .eq('id', p.deviceId as string);
            break;
        }
      },
    },
  ];
}
