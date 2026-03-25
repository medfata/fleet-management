import { createClient } from '@/lib/supabase/server';
import MapPageClient from './MapPageClient';

export default async function MapPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const tenantId = user?.user_metadata?.tenant_id ?? '';

  const { data: vehicles } = await supabase
    .from('vehicles')
    .select('id, plate, make, model, status')
    .eq('tenant_id', tenantId);

  return (
    <div className="h-full flex flex-col">
      <div className="px-6 py-4 border-b border-gray-200 bg-white">
        <h1 className="text-xl font-bold text-gray-900">Live Fleet Map</h1>
        <p className="text-sm text-gray-500">{vehicles?.length ?? 0} vehicles tracked</p>
      </div>
      <div className="flex-1 p-4">
        <MapPageClient vehicles={vehicles ?? []} tenantId={tenantId} />
      </div>
    </div>
  );
}
