import { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireRole } from '@/lib/auth';
import { createServiceClient } from '@/lib/supabase/server';
import { ok, created, badRequest, serverError } from '@/lib/api-response';
import { PRICING_PLANS, PricingPlan } from '@fleet/domain';
import { randomUUID } from 'crypto';
import { format, addMonths } from 'date-fns';

const CreateSubscriptionSchema = z.object({
  tenantId: z.string().uuid(),
  plan: z.enum(['starter', 'growth', 'enterprise']),
  customPricePerVehicle: z.number().positive().optional(),
});

export async function GET() {
  try {
    await requireRole('super_admin');
    const supabase = await createServiceClient();
    const { data, error } = await supabase
      .from('subscriptions')
      .select('*, tenants(name, slug, owner_email)')
      .order('created_at', { ascending: false });
    if (error) throw error;
    return ok(data);
  } catch (err) {
    return serverError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    await requireRole('super_admin');

    const body = await request.json();
    const parsed = CreateSubscriptionSchema.safeParse(body);
    if (!parsed.success) return badRequest(parsed.error.message);

    const planConfig = PRICING_PLANS[parsed.data.plan as PricingPlan];
    const pricePerVehicle = parsed.data.customPricePerVehicle ?? planConfig.pricePerVehicleMAD;

    const now = new Date();
    const periodStart = format(now, 'yyyy-MM-dd');
    const periodEnd = format(addMonths(now, 1), 'yyyy-MM-dd');

    const supabase = await createServiceClient();
    const { error } = await supabase.from('subscriptions').upsert({
      id: randomUUID(),
      tenant_id: parsed.data.tenantId,
      plan: parsed.data.plan,
      vehicle_limit: planConfig.vehicleLimit,
      price_per_vehicle_mad: pricePerVehicle,
      status: 'active',
      current_period_start: periodStart,
      current_period_end: periodEnd,
    });
    if (error) throw error;

    return created({ message: 'Subscription activated' });
  } catch (err) {
    return serverError(err);
  }
}
