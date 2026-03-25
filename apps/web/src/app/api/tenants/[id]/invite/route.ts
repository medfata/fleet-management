import { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireRole } from '@/lib/auth';
import { createServiceClient } from '@/lib/supabase/server';
import { created, badRequest, serverError } from '@/lib/api-response';

const InviteSchema = z.object({
  email: z.string().email(),
  role: z.enum(['fleet_manager', 'agent']),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireRole('fleet_manager', 'super_admin');
    const { id: tenantId } = await params;

    const body = await request.json();
    const parsed = InviteSchema.safeParse(body);
    if (!parsed.success) return badRequest(parsed.error.message);

    const supabase = await createServiceClient();

    const { data: inviteData, error: inviteError } = await supabase.auth.admin.inviteUserByEmail(
      parsed.data.email,
      {
        data: {
          tenant_id: tenantId,
          user_role: parsed.data.role,
        },
      }
    );
    if (inviteError) throw inviteError;

    await supabase.from('users').insert({
      id: inviteData.user.id,
      tenant_id: tenantId,
      email: parsed.data.email,
      role: parsed.data.role,
      status: 'invited',
    });

    return created({ userId: inviteData.user.id });
  } catch (err) {
    return serverError(err);
  }
}
