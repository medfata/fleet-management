import { NextRequest } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { createServiceClient } from '@/lib/supabase/server';
import { ok, notFound, serverError } from '@/lib/api-response';

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authUser = await requireAuth();
    const { id: alertId } = await params;
    const supabase = await createServiceClient();
    const { data, error } = await supabase
      .from('alerts')
      .update({
        status: 'acknowledged',
        acknowledged_at: new Date().toISOString(),
      })
      .eq('id', alertId)
      .eq('tenant_id', authUser.tenantId)
      .select()
      .single();
    if (error || !data) return notFound('Alert');
    return ok(data);
  } catch (err) {
    return serverError(err);
  }
}
