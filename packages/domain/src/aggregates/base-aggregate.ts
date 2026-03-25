import { DomainEvent } from '../events/base.js';

export abstract class AggregateRoot {
  readonly id: string;
  readonly tenantId: string;
  private _version: number = 0;
  private _uncommittedEvents: DomainEvent[] = [];

  constructor(id: string, tenantId: string) {
    this.id = id;
    this.tenantId = tenantId;
  }

  get version(): number {
    return this._version;
  }

  get uncommittedEvents(): ReadonlyArray<DomainEvent> {
    return this._uncommittedEvents;
  }

  protected apply(event: DomainEvent): void {
    this._uncommittedEvents.push(event);
    this._version++;
    this.when(event);
  }

  protected abstract when(event: DomainEvent): void;

  clearUncommittedEvents(): void {
    this._uncommittedEvents = [];
  }

  rehydrate(events: DomainEvent[]): void {
    for (const event of events) {
      this._version++;
      this.when(event);
    }
  }
}
