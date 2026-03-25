import { NextRequest } from 'next/server';
import { requireAuth, requireRole } from '@/lib/auth';
import { createClient, createServiceClient } from '@/lib/supabase/server';
import { ok, notFound, serverError, noContent } from '@/lib/api-response';

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authUser = await requireAuth();
    const { id } = await params;
    const supabase = await createClient();
    const { data, error } = await supabase
      .from('vehicles')
      .select(`
        *,
        obd_devices(id, serial, status, last_seen),
        vehicle_positions(*),
        trips(id, started_at, ended_at, distance_km, avg_speed_kmh)
      `)
      .eq('id', id)
      .eq('tenant_id', authUser.tenantId)
      .single();
    if (error || !data) return notFound('Vehicle');
    return ok(data);
  } catch (err) {
    return serverError(err);
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authUser = await requireRole('fleet_manager');
    const { id } = await params;
    const supabase = await createServiceClient();
    const { error } = await supabase
      .from('vehicles')
      .update({ status: 'inactive', updated_at: new Date().toISOString() })
      .eq('id', id)
      .eq('tenant_id', authUser.tenantId);
    if (error) throw error;
    return noContent();
  } catch (err) {
    return serverError(err);
  }
}
