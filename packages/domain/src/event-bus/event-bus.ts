import { EventEmitter } from 'events';
import { DomainEvent } from '../events/base.js';

type EventHandler<T extends DomainEvent = DomainEvent> = (event: T) => Promise<void> | void;

class DomainEventBus {
  private emitter = new EventEmitter();

  constructor() {
    this.emitter.setMaxListeners(100);
  }

  publish(event: DomainEvent): void {
    this.emitter.emit(event.type, event);
    this.emitter.emit('*', event);
  }

  publishAll(events: DomainEvent[]): void {
    for (const event of events) {
      this.publish(event);
    }
  }

  subscribe<T extends DomainEvent>(
    eventType: string,
    handler: EventHandler<T>
  ): () => void {
    const wrapped = (event: T) => {
      Promise.resolve(handler(event)).catch((err) => {
        console.error(`[EventBus] Handler error for ${eventType}:`, err);
      });
    };
    this.emitter.on(eventType, wrapped);
    return () => this.emitter.off(eventType, wrapped);
  }

  subscribeAll(handler: EventHandler): () => void {
    return this.subscribe('*', handler);
  }
}

export const eventBus = new DomainEventBus();
export type { EventHandler };
