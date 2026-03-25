import { createClient } from '@/lib/supabase/server';
import Link from 'next/link';
import { clsx } from 'clsx';

export default async function ClientsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const tenantId = user?.user_metadata?.tenant_id ?? '';

  const { data: clients } = await supabase
    .from('clients')
    .select('*')
    .eq('tenant_id', tenantId)
    .order('created_at', { ascending: false });

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-gray-900">Clients</h1>
        <Link
          href="/clients/new"
          className="bg-brand-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-brand-700"
        >
          Add Client
        </Link>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 border-b border-gray-200">
            <tr>
              <th className="px-4 py-3 text-left font-medium text-gray-500">Name</th>
              <th className="px-4 py-3 text-left font-medium text-gray-500">Phone</th>
              <th className="px-4 py-3 text-left font-medium text-gray-500">License</th>
              <th className="px-4 py-3 text-left font-medium text-gray-500">License Expiry</th>
              <th className="px-4 py-3 text-left font-medium text-gray-500">Status</th>
              <th />
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {clients?.map((c) => (
              <tr key={c.id} className="hover:bg-gray-50">
                <td className="px-4 py-3 font-medium text-gray-900">{c.full_name}</td>
                <td className="px-4 py-3 text-gray-600">{c.phone}</td>
                <td className="px-4 py-3 font-mono text-gray-700">{c.license_number}</td>
                <td className="px-4 py-3 text-gray-600 text-xs">{c.license_expiry}</td>
                <td className="px-4 py-3">
                  <span className={clsx(
                    'px-2 py-0.5 rounded-full text-xs font-medium',
                    c.status === 'active' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'
                  )}>
                    {c.status === 'active' ? 'Active' : 'Blacklisted'}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <Link href={`/clients/${c.id}`} className="text-brand-600 hover:underline text-xs">View</Link>
                </td>
              </tr>
            ))}
            {(!clients || clients.length === 0) && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-gray-400">
                  No clients yet.{' '}
                  <Link href="/clients/new" className="text-brand-600 hover:underline">Add a client</Link>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
