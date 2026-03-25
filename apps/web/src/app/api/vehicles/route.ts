import { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireRole, requireAuth } from '@/lib/auth';
import { getEventStore } from '@/lib/event-store';
import { createClient, createServiceClient } from '@/lib/supabase/server';
import { ok, created, badRequest, serverError } from '@/lib/api-response';
import { Vehicle } from '@/contexts/vehicle/vehicle-aggregate';
import { buildVehicleProjections } from '@/contexts/vehicle/projections';
import { ProjectionRunner } from '@fleet/event-store';

const CreateVehicleSchema = z.object({
  plate: z.string().min(2).max(20),
  make: z.string().min(1).max(50),
  model: z.string().min(1).max(50),
  year: z.number().int().min(1990).max(new Date().getFullYear() + 1),
  fuelType: z.enum(['petrol', 'diesel', 'hybrid', 'electric']),
  color: z.string().optional().default(''),
});

export async function GET() {
  try {
    const authUser = await requireAuth();
    const supabase = await createClient();
    const { data, error } = await supabase
      .from('vehicles')
      .select('*, obd_devices(serial, status, last_seen), vehicle_positions(*)')
      .eq('tenant_id', authUser.tenantId)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return ok(data);
  } catch (err) {
    return serverError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const authUser = await requireRole('fleet_manager');

    const body = await request.json();
    const parsed = CreateVehicleSchema.safeParse(body);
    if (!parsed.success) return badRequest(parsed.error.message);

    const supabase = await createServiceClient();

    // Check plate uniqueness within tenant
    const { data: existing } = await supabase
      .from('vehicles')
      .select('id')
      .eq('tenant_id', authUser.tenantId)
      .eq('plate', parsed.data.plate)
      .single();
    if (existing) return badRequest('Vehicle with this plate already exists');

    const vehicle = Vehicle.register({
      ...parsed.data,
      tenantId: authUser.tenantId,
    });

    const eventStore = await getEventStore();
    await eventStore.append([...vehicle.uncommittedEvents]);

    const runner = new ProjectionRunner(eventStore);
    buildVehicleProjections(supabase).forEach((p) => runner.register(p));
    for (const event of vehicle.uncommittedEvents) {
      await runner.processEvent(event);
    }

    return created({ vehicleId: vehicle.id });
  } catch (err) {
    return serverError(err);
  }
}
