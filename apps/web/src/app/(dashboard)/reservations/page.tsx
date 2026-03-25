import { createClient } from '@/lib/supabase/server';
import Link from 'next/link';
import { clsx } from 'clsx';

const STATUS_CONFIG = {
  pending: { label: 'Pending', class: 'bg-gray-100 text-gray-600' },
  confirmed: { label: 'Confirmed', class: 'bg-blue-100 text-blue-700' },
  active: { label: 'Active', class: 'bg-green-100 text-green-700' },
  completed: { label: 'Completed', class: 'bg-gray-100 text-gray-500' },
  cancelled: { label: 'Cancelled', class: 'bg-red-100 text-red-600' },
};

export default async function ReservationsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const { status } = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const tenantId = user?.user_metadata?.tenant_id ?? '';

  let query = supabase
    .from('reservations')
    .select('*, vehicles(plate, make, model), clients(full_name, phone)')
    .eq('tenant_id', tenantId)
    .order('created_at', { ascending: false });

  if (status) query = query.eq('status', status);

  const { data: reservations } = await query;

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-gray-900">Reservations</h1>
        <Link
          href="/reservations/new"
          className="bg-brand-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-brand-700"
        >
          New Reservation
        </Link>
      </div>

      {/* Status filter tabs */}
      <div className="flex gap-2 mb-4">
        {[undefined, 'active', 'pending', 'completed', 'cancelled'].map((s) => (
          <Link
            key={s ?? 'all'}
            href={s ? `/reservations?status=${s}` : '/reservations'}
            className={clsx(
              'px-3 py-1.5 text-sm rounded-lg border transition-colors',
              (status ?? undefined) === s
                ? 'bg-brand-600 text-white border-brand-600'
                : 'border-gray-200 text-gray-600 hover:bg-gray-50'
            )}
          >
            {s ? s.charAt(0).toUpperCase() + s.slice(1) : 'All'}
          </Link>
        ))}
      </div>

      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 border-b border-gray-200">
            <tr>
              <th className="px-4 py-3 text-left font-medium text-gray-500">Vehicle</th>
              <th className="px-4 py-3 text-left font-medium text-gray-500">Client</th>
              <th className="px-4 py-3 text-left font-medium text-gray-500">Period</th>
              <th className="px-4 py-3 text-left font-medium text-gray-500">Status</th>
              <th className="px-4 py-3 text-left font-medium text-gray-500">Total</th>
              <th />
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {reservations?.map((r) => {
              const sc = STATUS_CONFIG[r.status as keyof typeof STATUS_CONFIG];
              const vehicle = r.vehicles as { plate: string; make: string; model: string };
              const client = r.clients as { full_name: string; phone: string };
              return (
                <tr key={r.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3 font-medium">{vehicle?.plate} <span className="text-gray-500 font-normal">({vehicle?.make} {vehicle?.model})</span></td>
                  <td className="px-4 py-3 text-gray-700">{client?.full_name}</td>
                  <td className="px-4 py-3 text-gray-600 text-xs">{r.start_date} → {r.end_date}</td>
                  <td className="px-4 py-3">
                    <span className={clsx('px-2 py-0.5 rounded-full text-xs font-medium', sc?.class)}>
                      {sc?.label}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-gray-700">
                    {r.total_cost_mad ? `${Number(r.total_cost_mad).toLocaleString()} MAD` : '—'}
                  </td>
                  <td className="px-4 py-3">
                    <Link href={`/reservations/${r.id}`} className="text-brand-600 hover:underline text-xs">View</Link>
                  </td>
                </tr>
              );
            })}
            {(!reservations || reservations.length === 0) && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-gray-400">No reservations found</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
