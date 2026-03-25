import { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireAuth, requireRole } from '@/lib/auth';
import { getEventStore } from '@/lib/event-store';
import { createClient, createServiceClient } from '@/lib/supabase/server';
import { ok, created, badRequest, conflict, serverError } from '@/lib/api-response';
import { Reservation } from '@/contexts/reservation/reservation-aggregate';
import { buildReservationProjections } from '@/contexts/reservation/projections';
import { ProjectionRunner } from '@fleet/event-store';

const CreateReservationSchema = z.object({
  vehicleId: z.string().uuid(),
  clientId: z.string().uuid(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dailyRateMAD: z.number().positive(),
  includedKmPerDay: z.number().int().positive().default(200),
  excessKmRateMAD: z.number().positive().default(2.50),
});

export async function GET(request: NextRequest) {
  try {
    const authUser = await requireAuth();
    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status');

    const supabase = await createClient();
    let query = supabase
      .from('reservations')
      .select('*, vehicles(plate, make, model), clients(full_name, phone)')
      .eq('tenant_id', authUser.tenantId)
      .order('created_at', { ascending: false });

    if (status) query = query.eq('status', status);

    const { data, error } = await query;
    if (error) throw error;
    return ok(data);
  } catch (err) {
    return serverError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const authUser = await requireRole('fleet_manager', 'agent');

    const body = await request.json();
    const parsed = CreateReservationSchema.safeParse(body);
    if (!parsed.success) return badRequest(parsed.error.message);

    const supabase = await createServiceClient();

    // Check client is not blacklisted
    const { data: client } = await supabase
      .from('clients')
      .select('status')
      .eq('id', parsed.data.clientId)
      .single();
    if (client?.status === 'blacklisted') {
      return conflict('Client is blacklisted and cannot rent');
    }

    // Check vehicle is available
    const { data: vehicle } = await supabase
      .from('vehicles')
      .select('status')
      .eq('id', parsed.data.vehicleId)
      .single();
    if (vehicle?.status !== 'available') {
      return conflict('Vehicle is not available');
    }

    // Check no overlapping reservations
    const { data: overlap } = await supabase
      .from('reservations')
      .select('id')
      .eq('vehicle_id', parsed.data.vehicleId)
      .in('status', ['pending', 'confirmed', 'active'])
      .or(`start_date.lte.${parsed.data.endDate},end_date.gte.${parsed.data.startDate}`)
      .single();
    if (overlap) return conflict('Vehicle already has a reservation for this period');

    const reservation = Reservation.create({
      ...parsed.data,
      agentId: authUser.id,
      tenantId: authUser.tenantId,
    });

    const eventStore = await getEventStore();
    await eventStore.append([...reservation.uncommittedEvents]);

    const runner = new ProjectionRunner(eventStore);
    buildReservationProjections(supabase).forEach((p) => runner.register(p));
    for (const event of reservation.uncommittedEvents) {
      await runner.processEvent(event);
    }

    return created({ reservationId: reservation.id });
  } catch (err) {
    return serverError(err);
  }
}
