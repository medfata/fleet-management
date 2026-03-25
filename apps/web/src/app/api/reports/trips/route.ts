import { NextRequest } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { ok, serverError } from '@/lib/api-response';

export async function GET(request: NextRequest) {
  try {
    const authUser = await requireAuth();
    const { searchParams } = new URL(request.url);
    const vehicleId = searchParams.get('vehicleId');
    const from = searchParams.get('from');
    const to = searchParams.get('to');

    const supabase = await createClient();
    let query = supabase
      .from('trips')
      .select('*')
      .eq('tenant_id', authUser.tenantId)
      .order('started_at', { ascending: false })
      .limit(200);

    if (vehicleId) query = query.eq('vehicle_id', vehicleId);
    if (from) query = query.gte('started_at', from);
    if (to) query = query.lte('started_at', to);

    const { data, error } = await query;
    if (error) throw error;
    return ok(data);
  } catch (err) {
    return serverError(err);
  }
}
