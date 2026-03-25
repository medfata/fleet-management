import { NextRequest } from 'next/server';
import { requireRole } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { ok, badRequest, serverError } from '@/lib/api-response';
import { differenceInDays } from 'date-fns';

export async function GET(request: NextRequest) {
  try {
    const authUser = await requireRole('fleet_manager');
    const { searchParams } = new URL(request.url);
    const from = searchParams.get('from');
    const to = searchParams.get('to');

    if (!from || !to) return badRequest('from and to date params are required');

    const supabase = await createClient();
    const totalDays = Math.max(1, differenceInDays(new Date(to), new Date(from)));

    const { data: vehicles } = await supabase
      .from('vehicles')
      .select('id, plate, make, model')
      .eq('tenant_id', authUser.tenantId);

    const { data: reservations } = await supabase
      .from('reservations')
      .select('vehicle_id, start_date, end_date, status')
      .eq('tenant_id', authUser.tenantId)
      .in('status', ['active', 'completed'])
      .gte('start_date', from)
      .lte('end_date', to);

    if (!vehicles) return ok([]);

    const result = vehicles.map((vehicle) => {
      const vehicleReservations = (reservations ?? []).filter(
        (r) => r.vehicle_id === vehicle.id
      );
      const rentedDays = vehicleReservations.reduce((sum, r) => {
        const days = Math.min(
          differenceInDays(new Date(r.end_date), new Date(r.start_date)) + 1,
          totalDays
        );
        return sum + days;
      }, 0);

      return {
        vehicleId: vehicle.id,
        plate: vehicle.plate,
        make: vehicle.make,
        model: vehicle.model,
        rentedDays,
        idleDays: totalDays - rentedDays,
        utilizationRate: Math.round((rentedDays / totalDays) * 100),
        reservationCount: vehicleReservations.length,
      };
    });

    return ok(result);
  } catch (err) {
    return serverError(err);
  }
}
