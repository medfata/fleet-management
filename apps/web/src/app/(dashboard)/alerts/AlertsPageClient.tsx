'use client';

import { useState } from 'react';
import { clsx } from 'clsx';
import { useAlerts } from '@/hooks/useAlerts';

const SEVERITY_CONFIG = {
  critical: { label: 'Critical', class: 'bg-red-100 text-red-700', dot: 'bg-red-500' },
  warning: { label: 'Warning', class: 'bg-yellow-100 text-yellow-700', dot: 'bg-yellow-500' },
  info: { label: 'Info', class: 'bg-blue-100 text-blue-700', dot: 'bg-blue-400' },
};

interface AlertRow {
  id: string;
  alert_type: string;
  severity: string;
  message: string;
  status: string;
  triggered_at: string;
  vehicle_id: string | null;
  vehicles?: { plate: string; make: string; model: string } | null;
}

export default function AlertsPageClient({
  initialAlerts,
  tenantId,
}: {
  initialAlerts: AlertRow[];
  tenantId: string;
}) {
  const realtimeAlerts = useAlerts(tenantId);
  const [acknowledged, setAcknowledged] = useState<Set<string>>(new Set());

  // Merge realtime with server-rendered
  const allAlerts = [
    ...realtimeAlerts.filter((a) => !initialAlerts.some((ia) => ia.id === a.id)),
    ...initialAlerts,
  ] as AlertRow[];

  async function handleAcknowledge(id: string) {
    const res = await fetch(`/api/alerts/${id}/acknowledge`, { method: 'POST' });
    if (res.ok) {
      setAcknowledged((prev) => new Set([...prev, id]));
    }
  }

  return (
    <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
      <table className="w-full text-sm">
        <thead className="bg-gray-50 border-b border-gray-200">
          <tr>
            <th className="px-4 py-3 text-left font-medium text-gray-500 w-4"></th>
            <th className="px-4 py-3 text-left font-medium text-gray-500">Alert</th>
            <th className="px-4 py-3 text-left font-medium text-gray-500">Vehicle</th>
            <th className="px-4 py-3 text-left font-medium text-gray-500">Type</th>
            <th className="px-4 py-3 text-left font-medium text-gray-500">Severity</th>
            <th className="px-4 py-3 text-left font-medium text-gray-500">Time</th>
            <th className="px-4 py-3 text-left font-medium text-gray-500">Status</th>
            <th />
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {allAlerts.map((alert) => {
            const sc = SEVERITY_CONFIG[alert.severity as keyof typeof SEVERITY_CONFIG] ?? SEVERITY_CONFIG.info;
            const isAcknowledged = acknowledged.has(alert.id) || alert.status !== 'open';
            return (
              <tr key={alert.id} className={clsx('hover:bg-gray-50', isAcknowledged && 'opacity-60')}>
                <td className="px-4 py-3">
                  <span className={`w-2 h-2 rounded-full inline-block ${sc.dot}`} />
                </td>
                <td className="px-4 py-3 text-gray-900">{alert.message}</td>
                <td className="px-4 py-3 text-gray-600 font-mono text-xs">
                  {alert.vehicles?.plate ?? '—'}
                </td>
                <td className="px-4 py-3 text-gray-500 text-xs">{alert.alert_type.replace('_', ' ')}</td>
                <td className="px-4 py-3">
                  <span className={clsx('px-2 py-0.5 rounded-full text-xs font-medium', sc.class)}>
                    {sc.label}
                  </span>
                </td>
                <td className="px-4 py-3 text-gray-400 text-xs">
                  {new Date(alert.triggered_at).toLocaleString()}
                </td>
                <td className="px-4 py-3">
                  <span className={clsx(
                    'px-2 py-0.5 rounded-full text-xs font-medium',
                    alert.status === 'open' && !isAcknowledged ? 'bg-orange-100 text-orange-700' : 'bg-gray-100 text-gray-500'
                  )}>
                    {isAcknowledged ? 'Acknowledged' : alert.status}
                  </span>
                </td>
                <td className="px-4 py-3">
                  {!isAcknowledged && (
                    <button
                      onClick={() => handleAcknowledge(alert.id)}
                      className="text-xs text-brand-600 hover:underline"
                    >
                      Acknowledge
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
          {allAlerts.length === 0 && (
            <tr>
              <td colSpan={8} className="px-4 py-8 text-center text-gray-400">No alerts</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
