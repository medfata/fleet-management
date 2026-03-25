import { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireAuth, requireRole } from '@/lib/auth';
import { getEventStore } from '@/lib/event-store';
import { createClient, createServiceClient } from '@/lib/supabase/server';
import { ok, created, badRequest, serverError } from '@/lib/api-response';
import { Client } from '@/contexts/client/client-aggregate';
import { buildClientProjections } from '@/contexts/client/projections';
import { ProjectionRunner } from '@fleet/event-store';

const CreateClientSchema = z.object({
  fullName: z.string().min(2).max(100),
  phone: z.string().min(6).max(20),
  email: z.string().email().optional(),
  licenseNumber: z.string().min(2).max(30),
  licenseExpiry: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  nationalId: z.string().optional(),
});

export async function GET(request: NextRequest) {
  try {
    const authUser = await requireAuth();
    const { searchParams } = new URL(request.url);
    const search = searchParams.get('q');

    const supabase = await createClient();
    let query = supabase
      .from('clients')
      .select('*')
      .eq('tenant_id', authUser.tenantId)
      .order('created_at', { ascending: false });

    if (search) {
      query = query.or(`full_name.ilike.%${search}%,phone.ilike.%${search}%,license_number.ilike.%${search}%`);
    }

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
    const parsed = CreateClientSchema.safeParse(body);
    if (!parsed.success) return badRequest(parsed.error.message);

    const supabase = await createServiceClient();
    const client = Client.register({ ...parsed.data, tenantId: authUser.tenantId });
    const eventStore = await getEventStore();
    await eventStore.append([...client.uncommittedEvents]);

    const runner = new ProjectionRunner(eventStore);
    buildClientProjections(supabase).forEach((p) => runner.register(p));
    for (const event of client.uncommittedEvents) {
      await runner.processEvent(event);
    }

    return created({ clientId: client.id });
  } catch (err) {
    return serverError(err);
  }
}
