import { SupabaseClient } from '@supabase/supabase-js';
import { StoredEvent } from '@fleet/event-store';
import { Projection } from '@fleet/event-store';

export function buildIdentityProjections(supabase: SupabaseClient): Projection[] {
  return [
    {
      name: 'tenants-projection',
      eventTypes: ['TenantRegistered', 'SubscriptionPlanChanged'],
      handler: async (event: StoredEvent) => {
        const p = event.payload;
        switch (event.event_type) {
          case 'TenantRegistered':
            await supabase.from('tenants').upsert({
              id: event.stream_id,
              name: p.name,
              slug: p.slug,
              plan: p.plan,
              owner_email: p.ownerEmail,
              status: 'active',
              vehicle_count: 0,
            });
            break;
          case 'SubscriptionPlanChanged':
            await supabase.from('tenants')
              .update({ plan: p.newPlan, updated_at: new Date().toISOString() })
              .eq('id', event.stream_id);
            break;
        }
      },
    },
    {
      name: 'users-projection',
      eventTypes: ['UserActivated'],
      handler: async (event: StoredEvent) => {
        const p = event.payload;
        if (event.event_type === 'UserActivated') {
          await supabase.from('users')
            .update({ status: 'active', updated_at: new Date().toISOString() })
            .eq('id', p.userId as string)
            .eq('tenant_id', event.tenant_id);
        }
      },
    },
  ];
}
