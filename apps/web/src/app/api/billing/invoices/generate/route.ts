import { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireRole } from '@/lib/auth';
import { getEventStore } from '@/lib/event-store';
import { createServiceClient } from '@/lib/supabase/server';
import { created, badRequest, notFound, serverError } from '@/lib/api-response';
import { eventBus, createEvent, calculateInvoiceAmount, PricingPlan } from '@fleet/domain';
import { randomUUID } from 'crypto';
import { addDays, format } from 'date-fns';

const GenerateSchema = z.object({
  tenantId: z.string().uuid(),
});

export async function POST(request: NextRequest) {
  try {
    await requireRole('super_admin');

    const body = await request.json();
    const parsed = GenerateSchema.safeParse(body);
    if (!parsed.success) return badRequest(parsed.error.message);

    const supabase = await createServiceClient();

    // Get tenant subscription
    const { data: sub } = await supabase
      .from('subscriptions')
      .select('*, tenants(vehicle_count, plan)')
      .eq('tenant_id', parsed.data.tenantId)
      .single();

    if (!sub) return notFound('Subscription');

    const tenant = sub.tenants as { vehicle_count: number; plan: PricingPlan };
    const vehicleCount = tenant.vehicle_count;
    const plan = tenant.plan;

    let amountMAD: number;
    try {
      amountMAD = calculateInvoiceAmount(plan, vehicleCount);
    } catch {
      return badRequest('Enterprise pricing must be set manually');
    }

    const invoiceNumber = `INV-${format(new Date(), 'yyyyMM')}-${randomUUID().slice(0, 6).toUpperCase()}`;
    const dueAt = addDays(new Date(), 30).toISOString();
    const invoiceId = randomUUID();

    const { error } = await supabase.from('invoices').insert({
      id: invoiceId,
      tenant_id: parsed.data.tenantId,
      subscription_id: sub.id,
      invoice_number: invoiceNumber,
      vehicle_count: vehicleCount,
      amount_mad: amountMAD,
      status: 'pending',
      period_start: sub.current_period_start,
      period_end: sub.current_period_end,
      due_at: dueAt,
    });
    if (error) throw error;

    // Emit domain event
    const event = createEvent({
      type: 'InvoiceGenerated',
      aggregateId: invoiceId,
      aggregateType: 'Invoice',
      tenantId: parsed.data.tenantId,
      version: 1,
      payload: {
        invoiceNumber,
        vehicleCount,
        pricePerVehicleMAD: amountMAD / vehicleCount,
        totalMAD: amountMAD,
        periodStart: sub.current_period_start,
        periodEnd: sub.current_period_end,
        dueDate: dueAt,
      },
    });

    const eventStore = await getEventStore();
    await eventStore.append([event]);
    eventBus.publish(event);

    return created({ invoiceId, invoiceNumber, amountMAD });
  } catch (err) {
    return serverError(err);
  }
}
