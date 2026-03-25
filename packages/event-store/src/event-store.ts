import { SupabaseClient } from '@supabase/supabase-js';
import { DomainEvent } from '@fleet/domain';

export interface StoredEvent {
  id: string;
  stream_id: string;
  stream_type: string;
  event_type: string;
  tenant_id: string;
  payload: Record<string, unknown>;
  metadata: Record<string, unknown>;
  position: number;
  occurred_at: string;
  version: number;
}

export class EventStore {
  constructor(private supabase: SupabaseClient) {}

  async append(events: DomainEvent[]): Promise<void> {
    if (events.length === 0) return;

    const rows = events.map((e) => ({
      id: e.id,
      stream_id: e.aggregateId,
      stream_type: e.aggregateType,
      event_type: e.type,
      tenant_id: e.tenantId,
      payload: e.payload,
      metadata: e.metadata,
      occurred_at: e.occurredAt.toISOString(),
      version: e.version,
    }));

    const { error } = await this.supabase.from('domain_events').insert(rows);
    if (error) throw new Error(`EventStore.append failed: ${error.message}`);
  }

  async getEvents(streamId: string): Promise<StoredEvent[]> {
    const { data, error } = await this.supabase
      .from('domain_events')
      .select('*')
      .eq('stream_id', streamId)
      .order('position', { ascending: true });

    if (error) throw new Error(`EventStore.getEvents failed: ${error.message}`);
    return data ?? [];
  }

  async getEventsSince(position: number, tenantId?: string): Promise<StoredEvent[]> {
    let query = this.supabase
      .from('domain_events')
      .select('*')
      .gt('position', position)
      .order('position', { ascending: true });

    if (tenantId) {
      query = query.eq('tenant_id', tenantId);
    }

    const { data, error } = await query;
    if (error) throw new Error(`EventStore.getEventsSince failed: ${error.message}`);
    return data ?? [];
  }

  async getEventsByType(eventType: string, tenantId: string): Promise<StoredEvent[]> {
    const { data, error } = await this.supabase
      .from('domain_events')
      .select('*')
      .eq('event_type', eventType)
      .eq('tenant_id', tenantId)
      .order('position', { ascending: true });

    if (error) throw new Error(`EventStore.getEventsByType failed: ${error.message}`);
    return data ?? [];
  }
}
