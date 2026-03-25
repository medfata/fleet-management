import { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireRole } from '@/lib/auth';
import { getEventStore } from '@/lib/event-store';
import { createServiceClient } from '@/lib/supabase/server';
import { ok, created, badRequest, serverError } from '@/lib/api-response';
import { Tenant } from '@/contexts/identity/tenant-aggregate';
import { buildIdentityProjections } from '@/contexts/identity/projections';
import { ProjectionRunner } from '@fleet/event-store';

const CreateTenantSchema = z.object({
  name: z.string().min(2).max(100),
  slug: z.string().min(2).max(50).regex(/^[a-z0-9-]+$/),
  plan: z.enum(['starter', 'growth', 'enterprise']),
  ownerEmail: z.string().email(),
});

export async function GET() {
  try {
    await requireRole('super_admin');
    const supabase = await createServiceClient();
    const { data, error } = await supabase
      .from('tenants')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw error;
    return ok(data);
  } catch (err) {
    return serverError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    await requireRole('super_admin');

    const body = await request.json();
    const parsed = CreateTenantSchema.safeParse(body);
    if (!parsed.success) return badRequest(parsed.error.message);

    const supabase = await createServiceClient();

    // Check slug uniqueness
    const { data: existing } = await supabase
      .from('tenants')
      .select('id')
      .eq('slug', parsed.data.slug)
      .single();
    if (existing) return badRequest('Slug already taken');

    // Create aggregate & emit event
    const tenant = Tenant.register(parsed.data);
    const eventStore = await getEventStore();
    await eventStore.append([...tenant.uncommittedEvents]);

    // Project to read model
    const runner = new ProjectionRunner(eventStore);
    buildIdentityProjections(supabase).forEach((p) => runner.register(p));
    for (const event of tenant.uncommittedEvents) {
      await runner.processEvent(event);
    }

    // Invite owner to Supabase Auth
    const { data: inviteData, error: inviteError } = await supabase.auth.admin.inviteUserByEmail(
      parsed.data.ownerEmail,
      {
        data: {
          tenant_id: tenant.id,
          user_role: 'fleet_manager',
        },
      }
    );
    if (inviteError) throw inviteError;

    // Create user record
    await supabase.from('users').insert({
      id: inviteData.user.id,
      tenant_id: tenant.id,
      email: parsed.data.ownerEmail,
      role: 'fleet_manager',
      status: 'invited',
    });

    return created({ tenantId: tenant.id });
  } catch (err) {
    return serverError(err);
  }
}
