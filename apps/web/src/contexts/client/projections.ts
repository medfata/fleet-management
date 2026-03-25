import { SupabaseClient } from '@supabase/supabase-js';
import { StoredEvent, Projection } from '@fleet/event-store';

export function buildClientProjections(supabase: SupabaseClient): Projection[] {
  return [
    {
      name: 'clients-projection',
      eventTypes: ['ClientRegistered', 'ClientBlacklisted'],
      handler: async (event: StoredEvent) => {
        const p = event.payload;
        const now = new Date().toISOString();
        switch (event.event_type) {
          case 'ClientRegistered':
            await supabase.from('clients').upsert({
              id: event.stream_id,
              tenant_id: event.tenant_id,
              full_name: p.fullName,
              phone: p.phone,
              email: p.email ?? null,
              license_number: p.licenseNumber,
              license_expiry: p.licenseExpiry,
              national_id: p.nationalId ?? null,
              status: 'active',
            });
            break;
          case 'ClientBlacklisted':
            await supabase.from('clients')
              .update({
                status: 'blacklisted',
                blacklist_reason: p.reason,
                updated_at: now,
              })
              .eq('id', event.stream_id);
            break;
        }
      },
    },
  ];
}
