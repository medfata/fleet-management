import { requireAuth } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { ok, serverError } from '@/lib/api-response';

export async function GET() {
  try {
    const authUser = await requireAuth();
    const supabase = await createClient();

    const [
      { count: totalVehicles },
      { count: rentedVehicles },
      { count: maintenanceVehicles },
      { count: openAlerts },
      { count: activeReservations },
    ] = await Promise.all([
      supabase.from('vehicles').select('*', { count: 'exact', head: true }).eq('tenant_id', authUser.tenantId),
      supabase.from('vehicles').select('*', { count: 'exact', head: true }).eq('tenant_id', authUser.tenantId).eq('status', 'rented'),
      supabase.from('vehicles').select('*', { count: 'exact', head: true }).eq('tenant_id', authUser.tenantId).eq('status', 'maintenance'),
      supabase.from('alerts').select('*', { count: 'exact', head: true }).eq('tenant_id', authUser.tenantId).eq('status', 'open'),
      supabase.from('reservations').select('*', { count: 'exact', head: true }).eq('tenant_id', authUser.tenantId).eq('status', 'active'),
    ]);

    return ok({
      totalVehicles: totalVehicles ?? 0,
      rentedVehicles: rentedVehicles ?? 0,
      availableVehicles: (totalVehicles ?? 0) - (rentedVehicles ?? 0) - (maintenanceVehicles ?? 0),
      maintenanceVehicles: maintenanceVehicles ?? 0,
      openAlerts: openAlerts ?? 0,
      activeReservations: activeReservations ?? 0,
      utilizationRate: totalVehicles
        ? Math.round(((rentedVehicles ?? 0) / totalVehicles) * 100)
        : 0,
    });
  } catch (err) {
    return serverError(err);
  }
}
