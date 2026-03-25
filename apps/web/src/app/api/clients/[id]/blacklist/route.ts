import { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireRole } from '@/lib/auth';
import { getEventStore } from '@/lib/event-store';
import { createServiceClient } from '@/lib/supabase/server';
import { ok, badRequest, notFound, serverError } from '@/lib/api-response';
import { Client } from '@/contexts/client/client-aggregate';
import { buildClientProjections } from '@/contexts/client/projections';
import { ProjectionRunner } from '@fleet/event-store';

const BlacklistSchema = z.object({ reason: z.string().min(5).max(500) });

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authUser = await requireRole('fleet_manager');
    const { id: clientId } = await params;

    const body = await request.json();
    const parsed = BlacklistSchema.safeParse(body);
    if (!parsed.success) return badRequest(parsed.error.message);

    const eventStore = await getEventStore();
    const events = await eventStore.getEvents(clientId);
    if (events.length === 0) return notFound('Client');

    const client = new Client(clientId, authUser.tenantId);
    client.rehydrate(events as never);
    client.blacklist(parsed.data.reason, authUser.id);

    await eventStore.append([...client.uncommittedEvents]);

    const supabase = await createServiceClient();
    const runner = new ProjectionRunner(eventStore);
    buildClientProjections(supabase).forEach((p) => runner.register(p));
    for (const event of client.uncommittedEvents) {
      await runner.processEvent(event);
    }

    return ok({ clientId });
  } catch (err) {
    return serverError(err);
  }
}
