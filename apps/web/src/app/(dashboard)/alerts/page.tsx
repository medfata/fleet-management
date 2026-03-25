import { createClient } from '@/lib/supabase/server';
import AlertsPageClient from './AlertsPageClient';

export default async function AlertsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const tenantId = user?.user_metadata?.tenant_id ?? '';

  const { data: alerts } = await supabase
    .from('alerts')
    .select('*, vehicles(plate, make, model)')
    .eq('tenant_id', tenantId)
    .order('triggered_at', { ascending: false })
    .limit(100);

  return (
    <div className="p-6">
      <h1 className="text-2xl font-bold text-gray-900 mb-6">Alerts</h1>
      <AlertsPageClient initialAlerts={alerts ?? []} tenantId={tenantId} />
    </div>
  );
}
