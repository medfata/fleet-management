import { createClient } from '@/lib/supabase/server';
import ReportsPageClient from './ReportsPageClient';

export default async function ReportsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const tenantId = user?.user_metadata?.tenant_id ?? '';

  const { data: vehicles } = await supabase
    .from('vehicles')
    .select('id, plate, make, model')
    .eq('tenant_id', tenantId);

  return (
    <div className="p-6">
      <h1 className="text-2xl font-bold text-gray-900 mb-6">Reports</h1>
      <ReportsPageClient vehicles={vehicles ?? []} />
    </div>
  );
}
