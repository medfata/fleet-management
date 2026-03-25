import { DomainEvent } from '@fleet/domain';
import { EventStore, StoredEvent } from './event-store.js';

export type ProjectionHandler = (event: StoredEvent) => Promise<void>;

export interface Projection {
  name: string;
  eventTypes: string[];
  handler: ProjectionHandler;
}

export class ProjectionRunner {
  private projections: Projection[] = [];

  constructor(private eventStore: EventStore) {}

  register(projection: Projection): void {
    this.projections.push(projection);
  }

  async processEvent(event: DomainEvent): Promise<void> {
    const stored: StoredEvent = {
      id: event.id,
      stream_id: event.aggregateId,
      stream_type: event.aggregateType,
      event_type: event.type,
      tenant_id: event.tenantId,
      payload: event.payload as Record<string, unknown>,
      metadata: event.metadata,
      position: event.version,
      occurred_at: event.occurredAt.toISOString(),
      version: event.version,
    };

    const applicable = this.projections.filter(
      (p) => p.eventTypes.includes(event.type) || p.eventTypes.includes('*')
    );

    await Promise.all(applicable.map((p) => p.handler(stored)));
  }

  async rebuildAll(tenantId?: string): Promise<void> {
    const events = await this.eventStore.getEventsSince(0, tenantId);
    for (const event of events) {
      const applicable = this.projections.filter(
        (p) => p.eventTypes.includes(event.event_type) || p.eventTypes.includes('*')
      );
      for (const p of applicable) {
        await p.handler(event);
      }
    }
  }
}
