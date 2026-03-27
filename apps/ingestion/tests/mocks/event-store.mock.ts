/**
 * In-memory EventStore mock.
 *
 * Captures all appended domain events so tests can assert:
 *   - Which events were emitted
 *   - Event payload contents
 *   - Event ordering
 */

import type { DomainEvent } from '@fleet/domain';

export class MockEventStore {
  readonly events: DomainEvent[] = [];

  async append(events: DomainEvent[]): Promise<void> {
    this.events.push(...events);
  }

  async getEvents(streamId: string): Promise<DomainEvent[]> {
    return this.events.filter((e) => e.aggregateId === streamId);
  }

  async getEventsSince(_position: number, tenantId?: string): Promise<DomainEvent[]> {
    return tenantId
      ? this.events.filter((e) => e.tenantId === tenantId)
      : [...this.events];
  }

  // ── Assertion helpers ───────────────────────────────────────────────────────
  ofType(eventType: string): DomainEvent[] {
    return this.events.filter((e) => e.type === eventType);
  }

  lastOfType(eventType: string): DomainEvent | undefined {
    return this.ofType(eventType).at(-1);
  }

  countOfType(eventType: string): number {
    return this.ofType(eventType).length;
  }

  hasEventType(eventType: string): boolean {
    return this.events.some((e) => e.type === eventType);
  }

  reset(): void {
    this.events.length = 0;
  }
}
