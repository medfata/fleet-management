import { SupabaseClient } from '@supabase/supabase-js';
import { StoredEvent, Projection } from '@fleet/event-store';

export function buildReservationProjections(supabase: SupabaseClient): Projection[] {
  return [
    {
      name: 'reservations-projection',
      eventTypes: [
        'ReservationCreated',
        'ReservationConfirmed',
        'ReservationCancelled',
        'VehiclePickedUp',
        'VehicleReturned',
        'ExcessMileageDetected',
        'RentalContractGenerated',
      ],
      handler: async (event: StoredEvent) => {
        const p = event.payload;
        const now = new Date().toISOString();
        switch (event.event_type) {
          case 'ReservationCreated':
            await supabase.from('reservations').upsert({
              id: event.stream_id,
              tenant_id: event.tenant_id,
              vehicle_id: p.vehicleId,
              client_id: p.clientId,
              agent_id: p.agentId,
              status: 'pending',
              start_date: p.startDate,
              end_date: p.endDate,
              daily_rate_mad: p.dailyRateMAD,
              included_km_per_day: p.includedKmPerDay,
              excess_km_rate_mad: p.excessKmRateMAD,
            });
            // Update vehicle status to reserved
            await supabase.from('vehicles')
              .update({ status: 'rented', updated_at: now })
              .eq('id', p.vehicleId as string);
            break;

          case 'ReservationConfirmed':
            await supabase.from('reservations')
              .update({ status: 'confirmed', updated_at: now })
              .eq('id', event.stream_id);
            break;

          case 'ReservationCancelled':
            await supabase.from('reservations')
              .update({ status: 'cancelled', updated_at: now })
              .eq('id', event.stream_id);
            // Revert vehicle status
            const { data: res } = await supabase
              .from('reservations').select('vehicle_id').eq('id', event.stream_id).single();
            if (res) {
              await supabase.from('vehicles')
                .update({ status: 'available', updated_at: now })
                .eq('id', res.vehicle_id);
            }
            break;

          case 'VehiclePickedUp':
            await supabase.from('reservations')
              .update({
                status: 'active',
                pickup_odometer: p.pickupOdometerKm,
                updated_at: now,
              })
              .eq('id', event.stream_id);
            break;

          case 'VehicleReturned':
            await supabase.from('reservations')
              .update({
                status: 'completed',
                return_odometer: p.returnOdometerKm,
                updated_at: now,
              })
              .eq('id', event.stream_id);
            // Revert vehicle to available
            await supabase.from('vehicles')
              .update({ status: 'available', updated_at: now })
              .eq('id', p.vehicleId as string);
            break;

          case 'ExcessMileageDetected':
            await supabase.from('reservations')
              .update({ excess_km: p.excessKm, updated_at: now })
              .eq('id', event.stream_id);
            break;

          case 'RentalContractGenerated':
            await supabase.from('reservations')
              .update({ total_cost_mad: p.totalCostMAD, updated_at: now })
              .eq('id', event.stream_id);
            await supabase.from('rental_contracts').insert({
              reservation_id: event.stream_id,
              tenant_id: event.tenant_id,
              contract_number: p.contractNumber,
              total_cost_mad: p.totalCostMAD,
              base_cost_mad: p.baseCostMAD,
              excess_cost_mad: p.excessMileageCostMAD,
              file_url: p.fileUrl ?? null,
            });
            break;
        }
      },
    },
  ];
}
