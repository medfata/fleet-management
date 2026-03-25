import { NextRequest } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { ok, serverError } from '@/lib/api-response';

export async function GET(request: NextRequest) {
  try {
    const authUser = await requireAuth();
    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status');
    const vehicleId = searchParams.get('vehicleId');

    const supabase = await createClient();
    let query = supabase
      .from('alerts')
      .select('*, vehicles(plate, make, model)')
      .eq('tenant_id', authUser.tenantId)
      .order('triggered_at', { ascending: false })
      .limit(100);

    if (status) query = query.eq('status', status);
    if (vehicleId) query = query.eq('vehicle_id', vehicleId);

    const { data, error } = await query;
    if (error) throw error;
    return ok(data);
  } catch (err) {
    return serverError(err);
  }
}
