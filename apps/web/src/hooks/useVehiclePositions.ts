'use client';

import { useEffect, useState, useCallback } from 'react';
import { createClient } from '@/lib/supabase/client';

export interface VehiclePosition {
  vehicle_id: string;
  tenant_id: string;
  lat: number;
  lng: number;
  speed_kmh: number;
  heading: number;
  ignition_on: boolean;
  odometer_km: number;
  updated_at: string;
}

export function useVehiclePositions(tenantId: string) {
  const [positions, setPositions] = useState<Map<string, VehiclePosition>>(new Map());
  const supabase = createClient();

  const updatePosition = useCallback((pos: VehiclePosition) => {
    setPositions((prev) => {
      const next = new Map(prev);
      next.set(pos.vehicle_id, pos);
      return next;
    });
  }, []);

  useEffect(() => {
    if (!tenantId) return;

    // Initial fetch
    supabase
      .from('vehicle_positions')
      .select('*')
      .eq('tenant_id', tenantId)
      .then(({ data }) => {
        if (data) {
          const map = new Map(data.map((p) => [p.vehicle_id, p as VehiclePosition]));
          setPositions(map);
        }
      });

    // Real-time subscription
    const channel = supabase
      .channel(`positions-${tenantId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'vehicle_positions',
          filter: `tenant_id=eq.${tenantId}`,
        },
        (payload) => {
          if (payload.new) {
            updatePosition(payload.new as VehiclePosition);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [tenantId]);

  return Array.from(positions.values());
}
