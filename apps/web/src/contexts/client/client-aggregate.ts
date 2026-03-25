import {
  AggregateRoot,
  createEvent,
  ClientRegistered,
  ClientBlacklisted,
} from '@fleet/domain';
import { randomUUID } from 'crypto';

export class Client extends AggregateRoot {
  fullName!: string;
  phone!: string;
  email?: string;
  licenseNumber!: string;
  licenseExpiry!: string;
  status!: 'active' | 'blacklisted';

  static register(params: {
    fullName: string;
    phone: string;
    email?: string;
    licenseNumber: string;
    licenseExpiry: string;
    nationalId?: string;
    tenantId: string;
    clientId?: string;
  }): Client {
    const id = params.clientId ?? randomUUID();
    const client = new Client(id, params.tenantId);
    client.apply(createEvent<ClientRegistered['payload']>({
      type: 'ClientRegistered',
      aggregateId: id,
      aggregateType: 'Client',
      tenantId: params.tenantId,
      version: 1,
      payload: {
        fullName: params.fullName,
        phone: params.phone,
        email: params.email,
        licenseNumber: params.licenseNumber,
        licenseExpiry: params.licenseExpiry,
        nationalId: params.nationalId,
      },
    }));
    return client;
  }

  blacklist(reason: string, blacklistedBy: string): void {
    if (this.status === 'blacklisted') throw new Error('Client is already blacklisted');
    this.apply(createEvent<ClientBlacklisted['payload']>({
      type: 'ClientBlacklisted',
      aggregateId: this.id,
      aggregateType: 'Client',
      tenantId: this.tenantId,
      version: this.version + 1,
      payload: { reason, blacklistedBy },
    }));
  }

  protected when(event: { type: string; payload: unknown }): void {
    const p = event.payload as Record<string, unknown>;
    switch (event.type) {
      case 'ClientRegistered':
        this.fullName = p.fullName as string;
        this.phone = p.phone as string;
        this.email = p.email as string | undefined;
        this.licenseNumber = p.licenseNumber as string;
        this.licenseExpiry = p.licenseExpiry as string;
        this.status = 'active';
        break;
      case 'ClientBlacklisted':
        this.status = 'blacklisted';
        break;
    }
  }
}
