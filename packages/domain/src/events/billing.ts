import { DomainEvent } from './base.js';

export type PricingPlan = 'starter' | 'growth' | 'enterprise';

export type SubscriptionActivated = DomainEvent<{
  plan: PricingPlan;
  vehicleLimit: number;
  pricePerVehicleMAD: number;
  periodStartDate: string;
  periodEndDate: string;
}>;

export type SubscriptionRenewed = DomainEvent<{
  plan: PricingPlan;
  vehicleCount: number;
  amountMAD: number;
  newPeriodEnd: string;
}>;

export type SubscriptionSuspended = DomainEvent<{
  reason: 'payment_failed' | 'manual' | 'trial_ended';
  suspendedBy?: string;
}>;

export type InvoiceGenerated = DomainEvent<{
  invoiceNumber: string;
  vehicleCount: number;
  pricePerVehicleMAD: number;
  totalMAD: number;
  periodStart: string;
  periodEnd: string;
  dueDate: string;
}>;

export type PaymentReceived = DomainEvent<{
  invoiceId: string;
  amountMAD: number;
  paymentMethod: string;
  reference?: string;
}>;

export type PaymentFailed = DomainEvent<{
  invoiceId: string;
  reason: string;
}>;
