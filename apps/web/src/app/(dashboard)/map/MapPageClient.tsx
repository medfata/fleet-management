'use client';

import dynamic from 'next/dynamic';
import { useVehiclePositions } from '@/hooks/useVehiclePositions';
import { useAlerts } from '@/hooks/useAlerts';

const FleetMap = dynamic(() => import('@/components/map/FleetMap'), { ssr: false });

interface Props {
  vehicles: { id: string; plate: string; make: string; model: string; status: string }[];
  tenantId: string;
}

export default function MapPageClient({ vehicles, tenantId }: Props) {
  const positions = useVehiclePositions(tenantId);
  const alerts = useAlerts(tenantId);
  const openAlerts = alerts.filter((a) => a.status === 'open');

  return (
    <div className="flex gap-4 h-full">
      <div className="flex-1">
        <FleetMap vehicles={vehicles} positions={positions} />
      </div>

      {/* Side panel */}
      <div className="w-72 bg-white rounded-xl border border-gray-200 flex flex-col overflow-hidden">
        <div className="p-4 border-b border-gray-100">
          <h3 className="font-semibold text-sm text-gray-900">Live Alerts</h3>
          <p className="text-xs text-gray-500">{openAlerts.length} open</p>
        </div>
        <div className="flex-1 overflow-y-auto divide-y divide-gray-50">
          {openAlerts.length === 0 && (
            <p className="p-4 text-sm text-gray-400 text-center">No active alerts</p>
          )}
          {openAlerts.map((alert) => (
            <div key={alert.id} className="p-3 text-sm hover:bg-gray-50">
              <div className="flex items-start gap-2">
                <span className={`w-2 h-2 mt-1 rounded-full flex-shrink-0 ${
                  alert.severity === 'critical' ? 'bg-red-500' :
                  alert.severity === 'warning' ? 'bg-yellow-500' : 'bg-blue-400'
                }`} />
                <div>
                  <p className="text-gray-900 leading-tight">{alert.message}</p>
                  <p className="text-gray-400 text-xs mt-0.5">
                    {new Date(alert.triggered_at).toLocaleTimeString()}
                  </p>
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="p-3 border-t border-gray-100">
          <p className="text-xs text-gray-400 text-center">
            {positions.length} vehicle{positions.length !== 1 ? 's' : ''} online
          </p>
        </div>
      </div>
    </div>
  );
}
