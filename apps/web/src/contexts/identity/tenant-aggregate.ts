import { AggregateRoot, createEvent, TenantRegistered, SubscriptionPlanChanged, PricingPlan } from '@fleet/domain';
import { randomUUID } from 'crypto';

export class Tenant extends AggregateRoot {
  name!: string;
  slug!: string;
  plan!: PricingPlan;
  status!: 'active' | 'suspended' | 'cancelled';

  static register(params: {
    name: string;
    slug: string;
    plan: PricingPlan;
    ownerEmail: string;
    tenantId?: string;
  }): Tenant {
    const id = params.tenantId ?? randomUUID();
    const tenant = new Tenant(id, id);

    const event = createEvent<TenantRegistered['payload']>({
      type: 'TenantRegistered',
      aggregateId: id,
      aggregateType: 'Tenant',
      tenantId: id,
      version: 1,
      payload: {
        name: params.name,
        slug: params.slug,
        plan: params.plan,
        ownerEmail: params.ownerEmail,
      },
    });

    tenant.apply(event);
    return tenant;
  }

  changePlan(newPlan: PricingPlan, changedBy: string): void {
    const event = createEvent<SubscriptionPlanChanged['payload']>({
      type: 'SubscriptionPlanChanged',
      aggregateId: this.id,
      aggregateType: 'Tenant',
      tenantId: this.tenantId,
      version: this.version + 1,
      payload: {
        previousPlan: this.plan,
        newPlan,
        changedBy,
      },
    });
    this.apply(event);
  }

  protected when(event: { type: string; payload: unknown }): void {
    const payload = event.payload as Record<string, unknown>;
    switch (event.type) {
      case 'TenantRegistered':
        this.name = payload.name as string;
        this.slug = payload.slug as string;
        this.plan = payload.plan as PricingPlan;
        this.status = 'active';
        break;
      case 'SubscriptionPlanChanged':
        this.plan = payload.newPlan as PricingPlan;
        break;
    }
  }
}
