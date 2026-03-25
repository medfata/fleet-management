import { SupabaseClient } from '@supabase/supabase-js';
import { eventBus, AlertType, AlertSeverity } from '@fleet/domain';
import { randomUUID } from 'crypto';

async function createAlert(
  supabase: SupabaseClient,
  params: {
    tenantId: string;
    vehicleId?: string;
    alertType: AlertType;
    severity: AlertSeverity;
    message: string;
    data: Record<string, unknown>;
  }
) {
  const { error } = await supabase.from('alerts').insert({
    id: randomUUID(),
    tenant_id: params.tenantId,
    vehicle_id: params.vehicleId ?? null,
    alert_type: params.alertType,
    severity: params.severity,
    message: params.message,
    data: params.data,
    status: 'open',
    triggered_at: new Date().toISOString(),
  });
  if (error) console.error('[Alerting] Failed to create alert:', error.message);
}

export function registerAlertListeners(supabase: SupabaseClient): void {
  // Engine fault → critical alert
  eventBus.subscribe('EngineFaultDetected', async (event) => {
    const p = event.payload as {
      vehicleId: string;
      dtcCode: string;
      description: string;
      severity: string;
    };
    await createAlert(supabase, {
      tenantId: event.tenantId,
      vehicleId: p.vehicleId,
      alertType: 'engine_fault',
      severity: p.severity === 'critical' ? 'critical' : 'warning',
      message: `Engine fault detected: ${p.dtcCode} — ${p.description}`,
      data: event.payload as Record<string, unknown>,
    });

    // Auto-create maintenance record
    await supabase.from('maintenance_records').insert({
      id: randomUUID(),
      vehicle_id: p.vehicleId,
      tenant_id: event.tenantId,
      fault_code: p.dtcCode,
      description: p.description,
      status: 'open',
    });
  });

  // Speed exceeded
  eventBus.subscribe('SpeedThresholdExceeded', async (event) => {
    const p = event.payload as {
      vehicleId: string;
      speedKmh: number;
      thresholdKmh: number;
    };
    await createAlert(supabase, {
      tenantId: event.tenantId,
      vehicleId: p.vehicleId,
      alertType: 'speed_exceeded',
      severity: 'warning',
      message: `Speed alert: ${p.speedKmh} km/h (threshold: ${p.thresholdKmh} km/h)`,
      data: event.payload as Record<string, unknown>,
    });
  });

  // GPS position → geofence check
  eventBus.subscribe('GPSPositionReceived', async (event) => {
    const p = event.payload as {
      vehicleId: string;
      lat: number;
      lng: number;
    };

    // Fetch active geofence rules for this vehicle
    const { data: rules } = await supabase
      .from('alert_rules')
      .select('*')
      .eq('tenant_id', event.tenantId)
      .eq('vehicle_id', p.vehicleId)
      .eq('rule_type', 'geofence_breach')
      .eq('enabled', true);

    if (!rules) return;

    for (const rule of rules) {
      const config = rule.config as {
        centerLat: number;
        centerLng: number;
        radiusKm: number;
      };
      const distance = haversineKm(p.lat, p.lng, config.centerLat, config.centerLng);
      if (distance > config.radiusKm) {
        await createAlert(supabase, {
          tenantId: event.tenantId,
          vehicleId: p.vehicleId,
          alertType: 'geofence_breach',
          severity: 'critical',
          message: `Vehicle left geofence zone (${distance.toFixed(1)} km from center)`,
          data: { ...event.payload as Record<string, unknown>, distanceKm: distance },
        });
      }
    }
  });
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
