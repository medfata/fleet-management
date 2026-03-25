import { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireRole } from '@/lib/auth';
import { createServiceClient } from '@/lib/supabase/server';
import { created, badRequest, serverError } from '@/lib/api-response';
import { randomUUID } from 'crypto';

const InspectionSchema = z.object({
  inspectionType: z.enum(['pickup', 'return']),
  notes: z.string().optional(),
  photos: z.array(z.string().url()).default([]),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authUser = await requireRole('fleet_manager', 'agent');
    const { id: reservationId } = await params;

    const body = await request.json();
    const parsed = InspectionSchema.safeParse(body);
    if (!parsed.success) return badRequest(parsed.error.message);

    const supabase = await createServiceClient();
    const id = randomUUID();
    const { error } = await supabase.from('inspections').insert({
      id,
      reservation_id: reservationId,
      tenant_id: authUser.tenantId,
      inspection_type: parsed.data.inspectionType,
      notes: parsed.data.notes ?? null,
      photos: parsed.data.photos,
    });
    if (error) throw error;

    return created({ inspectionId: id });
  } catch (err) {
    return serverError(err);
  }
}
