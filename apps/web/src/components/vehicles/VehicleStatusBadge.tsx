import { clsx } from 'clsx';

const STATUS_CONFIG = {
  available: { label: 'Available', class: 'bg-green-100 text-green-700' },
  rented: { label: 'Rented', class: 'bg-blue-100 text-blue-700' },
  maintenance: { label: 'Maintenance', class: 'bg-yellow-100 text-yellow-700' },
  inactive: { label: 'Inactive', class: 'bg-gray-100 text-gray-500' },
};

export default function VehicleStatusBadge({ status }: { status: string }) {
  const config = STATUS_CONFIG[status as keyof typeof STATUS_CONFIG] ?? STATUS_CONFIG.inactive;
  return (
    <span className={clsx('px-2 py-0.5 rounded-full text-xs font-medium', config.class)}>
      {config.label}
    </span>
  );
}
