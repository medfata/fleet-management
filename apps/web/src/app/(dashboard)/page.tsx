import { createClient } from '@/lib/supabase/server';
import Link from 'next/link';

async function getFleetOverview(tenantId: string) {
  const res = await fetch(`${process.env.NEXT_PUBLIC_APP_URL}/api/reports/fleet-overview`, {
    headers: { Cookie: '' },
    cache: 'no-store',
  });
  return res.ok ? res.json() : null;
}

export default async function DashboardPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const tenantId = user?.user_metadata?.tenant_id ?? '';

  // Fetch recent alerts
  const { data: recentAlerts } = await supabase
    .from('alerts')
    .select('*, vehicles(plate)')
    .eq('tenant_id', tenantId)
    .eq('status', 'open')
    .order('triggered_at', { ascending: false })
    .limit(5);

  // Fetch active reservations
  const { data: activeReservations } = await supabase
    .from('reservations')
    .select('*, vehicles(plate, make, model), clients(full_name)')
    .eq('tenant_id', tenantId)
    .eq('status', 'active')
    .order('created_at', { ascending: false })
    .limit(5);

  // Fetch fleet stats
  const [
    { count: totalVehicles },
    { count: rentedVehicles },
    { count: openAlerts },
  ] = await Promise.all([
    supabase.from('vehicles').select('*', { count: 'exact', head: true }).eq('tenant_id', tenantId),
    supabase.from('vehicles').select('*', { count: 'exact', head: true }).eq('tenant_id', tenantId).eq('status', 'rented'),
    supabase.from('alerts').select('*', { count: 'exact', head: true }).eq('tenant_id', tenantId).eq('status', 'open'),
  ]);

  const utilizationRate = totalVehicles ? Math.round(((rentedVehicles ?? 0) / totalVehicles) * 100) : 0;

  return (
    <div className="p-6">
      <h1 className="text-2xl font-bold text-gray-900 mb-6">Fleet Overview</h1>

      {/* KPI cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <StatCard label="Total Vehicles" value={totalVehicles ?? 0} />
        <StatCard label="Currently Rented" value={rentedVehicles ?? 0} color="blue" />
        <StatCard label="Utilization Rate" value={`${utilizationRate}%`} color="green" />
        <StatCard label="Open Alerts" value={openAlerts ?? 0} color={(openAlerts ?? 0) > 0 ? 'red' : 'gray'} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Active Reservations */}
        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold text-gray-900">Active Rentals</h2>
            <Link href="/reservations?status=active" className="text-sm text-brand-600 hover:underline">View all</Link>
          </div>
          {activeReservations && activeReservations.length > 0 ? (
            <div className="space-y-3">
              {activeReservations.map((r) => (
                <div key={r.id} className="flex items-center justify-between text-sm">
                  <div>
                    <span className="font-medium">{(r.vehicles as { plate: string }).plate}</span>
                    <span className="text-gray-500 ml-2">— {(r.clients as { full_name: string }).full_name}</span>
                  </div>
                  <span className="text-gray-500">{r.end_date}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-gray-400">No active rentals</p>
          )}
        </div>

        {/* Open Alerts */}
        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold text-gray-900">Open Alerts</h2>
            <Link href="/alerts" className="text-sm text-brand-600 hover:underline">View all</Link>
          </div>
          {recentAlerts && recentAlerts.length > 0 ? (
            <div className="space-y-3">
              {recentAlerts.map((a) => (
                <div key={a.id} className="flex items-center gap-3 text-sm">
                  <span className={`w-2 h-2 rounded-full flex-shrink-0 ${
                    a.severity === 'critical' ? 'bg-red-500' :
                    a.severity === 'warning' ? 'bg-yellow-500' : 'bg-blue-400'
                  }`} />
                  <div className="min-w-0">
                    <p className="truncate">{a.message}</p>
                    <p className="text-gray-400 text-xs">{(a.vehicles as { plate: string })?.plate}</p>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-gray-400">No open alerts</p>
          )}
        </div>
      </div>
    </div>
  );
}

function StatCard({
  label,
  value,
  color = 'gray',
}: {
  label: string;
  value: string | number;
  color?: 'gray' | 'blue' | 'green' | 'red';
}) {
  const colors = {
    gray: 'text-gray-900',
    blue: 'text-blue-600',
    green: 'text-green-600',
    red: 'text-red-600',
  };

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5">
      <p className="text-sm text-gray-500 mb-1">{label}</p>
      <p className={`text-3xl font-bold ${colors[color]}`}>{value}</p>
    </div>
  );
}
