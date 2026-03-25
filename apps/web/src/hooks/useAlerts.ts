'use client';

import { useEffect, useState, useCallback } from 'react';
import { createClient } from '@/lib/supabase/client';

export interface Alert {
  id: string;
  tenant_id: string;
  vehicle_id: string | null;
  alert_type: string;
  severity: 'info' | 'warning' | 'critical';
  message: string;
  status: 'open' | 'acknowledged' | 'resolved';
  triggered_at: string;
}

export function useAlerts(tenantId: string) {
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const supabase = createClient();

  useEffect(() => {
    if (!tenantId) return;

    // Initial fetch
    supabase
      .from('alerts')
      .select('*')
      .eq('tenant_id', tenantId)
      .eq('status', 'open')
      .order('triggered_at', { ascending: false })
      .limit(50)
      .then(({ data }) => {
        if (data) setAlerts(data as Alert[]);
      });

    // Real-time subscription for new alerts
    const channel = supabase
      .channel(`alerts-${tenantId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'alerts',
          filter: `tenant_id=eq.${tenantId}`,
        },
        (payload) => {
          setAlerts((prev) => [payload.new as Alert, ...prev]);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [tenantId]);

  return alerts;
}
