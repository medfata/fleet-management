import { EventStore } from '@fleet/event-store';
import { createServiceClient } from './supabase/server';

export async function getEventStore(): Promise<EventStore> {
  const supabase = await createServiceClient();
  return new EventStore(supabase);
}
