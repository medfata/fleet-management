import { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireRole } from '@/lib/auth';
import { getEventStore } from '@/lib/event-store';
import { createServiceClient } from '@/lib/supabase/server';
import { ok, badRequest, notFound, serverError } from '@/lib/api-response';
import { Vehicle } from '@/contexts/vehicle/vehicle-aggregate';
import { buildVehicleProjections } from '@/contexts/vehicle/projections';
import { EventStore, ProjectionRunner } from '@fleet/event-store';

const AssignSchema = z.object({
  deviceSerial: z.string().min(1),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authUser = await requireRole('fleet_manager');
    const { id: vehicleId } = await params;

    const body = await request.json();
    const parsed = AssignSchema.safeParse(body);
    if (!parsed.success) return badRequest(parsed.error.message);

    const supabase = await createServiceClient();

    // Validate device exists, belongs to tenant, and is unassigned
    const { data: device } = await supabase
      .from('obd_devices')
      .select('id, serial, status')
      .eq('serial', parsed.data.deviceSerial)
      .single();

    if (!device) return notFound('OBD Device');
    if (device.status === 'assigned') return badRequest('Device is already assigned to another vehicle');

    // Load vehicle from event store
    const eventStore = await getEventStore();
    const events = await eventStore.getEvents(vehicleId);
    if (events.length === 0) return notFound('Vehicle');

    const vehicle = new Vehicle(vehicleId, authUser.tenantId);
    vehicle.rehydrate(events as never);
    vehicle.assignOBDDevice(device.id, device.serial, authUser.id);

    await eventStore.append([...vehicle.uncommittedEvents]);

    const runner = new ProjectionRunner(eventStore);
    buildVehicleProjections(supabase).forEach((p) => runner.register(p));
    for (const event of vehicle.uncommittedEvents) {
      await runner.processEvent(event);
    }

    return ok({ vehicleId, deviceId: device.id });
  } catch (err) {
    return serverError(err);
  }
}
