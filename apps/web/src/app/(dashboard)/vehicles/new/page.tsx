'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

const FUEL_TYPES = ['petrol', 'diesel', 'hybrid', 'electric'] as const;
const CURRENT_YEAR = new Date().getFullYear();
const YEARS = Array.from({ length: 30 }, (_, i) => CURRENT_YEAR - i);

export default function NewVehiclePage() {
  const router = useRouter();
  const [form, setForm] = useState({
    plate: '', make: '', model: '', year: CURRENT_YEAR,
    fuelType: 'petrol' as typeof FUEL_TYPES[number], color: '',
  });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');

    const res = await fetch('/api/vehicles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(form),
    });

    if (res.ok) {
      router.push('/vehicles');
    } else {
      const body = await res.json();
      setError(body.error ?? 'Failed to create vehicle');
      setLoading(false);
    }
  }

  return (
    <div className="p-6 max-w-xl">
      <h1 className="text-2xl font-bold text-gray-900 mb-6">Add Vehicle</h1>

      <form onSubmit={handleSubmit} className="bg-white rounded-xl border border-gray-200 p-6 space-y-4">
        {error && (
          <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">{error}</div>
        )}

        <FormField label="Plate Number" required>
          <input type="text" value={form.plate} onChange={(e) => setForm({ ...form, plate: e.target.value })}
            className="input" placeholder="12345-A-1" required />
        </FormField>

        <div className="grid grid-cols-2 gap-4">
          <FormField label="Make" required>
            <input type="text" value={form.make} onChange={(e) => setForm({ ...form, make: e.target.value })}
              className="input" placeholder="Toyota" required />
          </FormField>
          <FormField label="Model" required>
            <input type="text" value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })}
              className="input" placeholder="Yaris" required />
          </FormField>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <FormField label="Year" required>
            <select value={form.year} onChange={(e) => setForm({ ...form, year: Number(e.target.value) })} className="input">
              {YEARS.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </FormField>
          <FormField label="Fuel Type" required>
            <select value={form.fuelType} onChange={(e) => setForm({ ...form, fuelType: e.target.value as typeof FUEL_TYPES[number] })} className="input">
              {FUEL_TYPES.map((ft) => <option key={ft} value={ft}>{ft.charAt(0).toUpperCase() + ft.slice(1)}</option>)}
            </select>
          </FormField>
        </div>

        <FormField label="Color">
          <input type="text" value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })}
            className="input" placeholder="White" />
        </FormField>

        <div className="flex gap-3 pt-2">
          <button type="submit" disabled={loading}
            className="bg-brand-600 text-white px-5 py-2 rounded-lg text-sm font-medium hover:bg-brand-700 disabled:opacity-50">
            {loading ? 'Adding...' : 'Add Vehicle'}
          </button>
          <button type="button" onClick={() => router.back()}
            className="text-gray-600 px-5 py-2 rounded-lg text-sm border border-gray-200 hover:bg-gray-50">
            Cancel
          </button>
        </div>
      </form>

      <style jsx>{`
        .input {
          width: 100%; border: 1px solid #d1d5db; border-radius: 8px;
          padding: 8px 12px; font-size: 14px; outline: none;
        }
        .input:focus { ring: 2px; ring-color: #0284c7; }
      `}</style>
    </div>
  );
}

function FormField({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-sm font-medium text-gray-700 mb-1">
        {label}{required && <span className="text-red-500 ml-1">*</span>}
      </label>
      {children}
    </div>
  );
}
