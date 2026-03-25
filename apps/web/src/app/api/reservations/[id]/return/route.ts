import { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireRole } from '@/lib/auth';
import { getEventStore } from '@/lib/event-store';
import { createServiceClient } from '@/lib/supabase/server';
import { ok, badRequest, notFound, serverError } from '@/lib/api-response';
import { Reservation } from '@/contexts/reservation/reservation-aggregate';
import { buildReservationProjections } from '@/contexts/reservation/projections';
import { ProjectionRunner } from '@fleet/event-store';

const ReturnSchema = z.object({
  returnOdometerKm: z.number().nonnegative(),
  inspectionId: z.string().uuid().optional(),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authUser = await requireRole('fleet_manager', 'agent');
    const { id: reservationId } = await params;

    const body = await request.json();
    const parsed = ReturnSchema.safeParse(body);
    if (!parsed.success) return badRequest(parsed.error.message);

    const eventStore = await getEventStore();
    const events = await eventStore.getEvents(reservationId);
    if (events.length === 0) return notFound('Reservation');

    const reservation = new Reservation(reservationId, authUser.tenantId);
    reservation.rehydrate(events as never);
    reservation.recordReturn(parsed.data.returnOdometerKm, parsed.data.inspectionId);

    await eventStore.append([...reservation.uncommittedEvents]);

    const supabase = await createServiceClient();
    const runner = new ProjectionRunner(eventStore);
    buildReservationProjections(supabase).forEach((p) => runner.register(p));
    for (const event of reservation.uncommittedEvents) {
      await runner.processEvent(event);
    }

    // Get contract details from read model
    const { data: contract } = await supabase
      .from('rental_contracts')
      .select('*')
      .eq('reservation_id', reservationId)
      .single();

    return ok({ reservationId, status: 'completed', contract });
  } catch (err) {
    return serverError(err);
  }
}
