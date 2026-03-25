import { randomUUID } from 'crypto';

export interface DomainEvent<TPayload = Record<string, unknown>> {
  id: string;
  type: string;
  aggregateId: string;
  aggregateType: string;
  tenantId: string;
  payload: TPayload;
  metadata: Record<string, unknown>;
  occurredAt: Date;
  version: number;
}

export function createEvent<TPayload>(
  params: Omit<DomainEvent<TPayload>, 'id' | 'occurredAt' | 'metadata'> & {
    metadata?: Record<string, unknown>;
  }
): DomainEvent<TPayload> {
  return {
    id: randomUUID(),
    occurredAt: new Date(),
    metadata: params.metadata ?? {},
    ...params,
  };
}
