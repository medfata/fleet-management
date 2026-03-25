'use client';

import { useState } from 'react';
import { format, subDays } from 'date-fns';

interface Vehicle {
  id: string;
  plate: string;
  make: string;
  model: string;
}

interface UtilizationRow {
  vehicleId: string;
  plate: string;
  make: string;
  model: string;
  rentedDays: number;
  idleDays: number;
  utilizationRate: number;
  reservationCount: number;
}

export default function ReportsPageClient({ vehicles }: { vehicles: Vehicle[] }) {
  const [from, setFrom] = useState(format(subDays(new Date(), 30), 'yyyy-MM-dd'));
  const [to, setTo] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [data, setData] = useState<UtilizationRow[] | null>(null);
  const [loading, setLoading] = useState(false);

  async function loadReport() {
    setLoading(true);
    const res = await fetch(`/api/reports/utilization?from=${from}&to=${to}`);
    if (res.ok) {
      const body = await res.json();
      setData(body.data);
    }
    setLoading(false);
  }

  return (
    <div>
      {/* Report controls */}
      <div className="bg-white rounded-xl border border-gray-200 p-5 mb-6">
        <h2 className="font-semibold text-gray-900 mb-4">Fleet Utilization Report</h2>
        <div className="flex gap-4 items-end">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">From</label>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)}
              className="border border-gray-300 rounded-lg px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">To</label>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)}
              className="border border-gray-300 rounded-lg px-3 py-2 text-sm" />
          </div>
          <button onClick={loadReport} disabled={loading}
            className="bg-brand-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-brand-700 disabled:opacity-50">
            {loading ? 'Loading...' : 'Generate Report'}
          </button>
        </div>
      </div>

      {data && (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className="px-4 py-3 text-left font-medium text-gray-500">Vehicle</th>
                <th className="px-4 py-3 text-right font-medium text-gray-500">Rented Days</th>
                <th className="px-4 py-3 text-right font-medium text-gray-500">Idle Days</th>
                <th className="px-4 py-3 text-right font-medium text-gray-500">Utilization</th>
                <th className="px-4 py-3 text-right font-medium text-gray-500">Reservations</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {data.map((row) => (
                <tr key={row.vehicleId} className="hover:bg-gray-50">
                  <td className="px-4 py-3">
                    <span className="font-mono font-medium">{row.plate}</span>
                    <span className="text-gray-500 ml-2 text-xs">{row.make} {row.model}</span>
                  </td>
                  <td className="px-4 py-3 text-right text-gray-700">{row.rentedDays}</td>
                  <td className="px-4 py-3 text-right text-gray-500">{row.idleDays}</td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex items-center justify-end gap-2">
                      <div className="w-20 bg-gray-200 rounded-full h-1.5">
                        <div
                          className="bg-brand-600 h-1.5 rounded-full"
                          style={{ width: `${Math.min(100, row.utilizationRate)}%` }}
                        />
                      </div>
                      <span className="text-gray-700 font-medium">{row.utilizationRate}%</span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right text-gray-700">{row.reservationCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
