export type PricingPlan = 'starter' | 'growth' | 'enterprise';

export interface PlanConfig {
  name: string;
  vehicleLimit: number | null;
  pricePerVehicleMAD: number | null;
}

export const PRICING_PLANS: Record<PricingPlan, PlanConfig> = {
  starter: {
    name: 'Starter',
    vehicleLimit: 5,
    pricePerVehicleMAD: 300,
  },
  growth: {
    name: 'Growth',
    vehicleLimit: 20,
    pricePerVehicleMAD: 250,
  },
  enterprise: {
    name: 'Enterprise',
    vehicleLimit: null,
    pricePerVehicleMAD: null,
  },
};

export function getPricePerVehicle(plan: PricingPlan): number {
  const config = PRICING_PLANS[plan];
  if (config.pricePerVehicleMAD === null) {
    throw new Error('Enterprise pricing is negotiated separately');
  }
  return config.pricePerVehicleMAD;
}

export function calculateInvoiceAmount(plan: PricingPlan, vehicleCount: number): number {
  return getPricePerVehicle(plan) * vehicleCount;
}
