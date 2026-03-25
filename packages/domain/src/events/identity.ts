import { DomainEvent } from './base.js';

export type TenantRegistered = DomainEvent<{
  name: string;
  slug: string;
  plan: 'starter' | 'growth' | 'enterprise';
  ownerEmail: string;
}>;

export type UserInvited = DomainEvent<{
  email: string;
  role: 'fleet_manager' | 'agent';
  invitedBy: string;
}>;

export type UserActivated = DomainEvent<{
  email: string;
  userId: string;
}>;

export type RoleAssigned = DomainEvent<{
  userId: string;
  role: 'fleet_manager' | 'agent';
  assignedBy: string;
}>;

export type SubscriptionPlanChanged = DomainEvent<{
  previousPlan: string;
  newPlan: string;
  changedBy: string;
}>;
