import { createClient } from '@/lib/supabase/server';
import Link from 'next/link';
import VehicleStatusBadge from '@/components/vehicles/VehicleStatusBadge';

export default async function VehiclesPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const tenantId = user?.user_metadata?.tenant_id ?? '';

  const { data: vehicles } = await supabase
    .from('vehicles')
    .select('*, vehicle_positions(lat, lng, speed_kmh, ignition_on, updated_at)')
    .eq('tenant_id', tenantId)
    .order('created_at', { ascending: false });

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-gray-900">Vehicles</h1>
        <Link
          href="/vehicles/new"
          className="bg-brand-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-brand-700 transition-colors"
        >
          Add Vehicle
        </Link>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 border-b border-gray-200">
            <tr>
              <th className="px-4 py-3 text-left font-medium text-gray-500">Vehicle</th>
              <th className="px-4 py-3 text-left font-medium text-gray-500">Plate</th>
              <th className="px-4 py-3 text-left font-medium text-gray-500">Status</th>
              <th className="px-4 py-3 text-left font-medium text-gray-500">Odometer</th>
              <th className="px-4 py-3 text-left font-medium text-gray-500">Last Seen</th>
              <th className="px-4 py-3 text-left font-medium text-gray-500">OBD</th>
              <th />
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {vehicles?.map((v) => {
              const pos = v.vehicle_positions as { updated_at?: string } | null;
              return (
                <tr key={v.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3 font-medium text-gray-900">
                    {v.make} {v.model} ({v.year})
                  </td>
                  <td className="px-4 py-3 font-mono text-gray-700">{v.plate}</td>
                  <td className="px-4 py-3">
                    <VehicleStatusBadge status={v.status} />
                  </td>
                  <td className="px-4 py-3 text-gray-600">
                    {v.odometer_km ? `${Number(v.odometer_km).toLocaleString()} km` : '—'}
                  </td>
                  <td className="px-4 py-3 text-gray-500 text-xs">
                    {v.last_seen_at
                      ? new Date(v.last_seen_at).toLocaleString()
                      : '—'}
                  </td>
                  <td className="px-4 py-3">
                    {v.obd_device_id ? (
                      <span className="text-green-600 text-xs font-medium">● Connected</span>
                    ) : (
                      <span className="text-gray-400 text-xs">Not assigned</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <Link
                      href={`/vehicles/${v.id}`}
                      className="text-brand-600 hover:underline text-xs"
                    >
                      View
                    </Link>
                  </td>
                </tr>
              );
            })}
            {(!vehicles || vehicles.length === 0) && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-gray-400">
                  No vehicles yet.{' '}
                  <Link href="/vehicles/new" className="text-brand-600 hover:underline">
                    Add your first vehicle
                  </Link>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
