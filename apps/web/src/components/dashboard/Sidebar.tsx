'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { clsx } from 'clsx';

const NAV_ITEMS = [
  { href: '/', label: 'Dashboard', icon: '⊞' },
  { href: '/map', label: 'Live Map', icon: '⊙' },
  { href: '/vehicles', label: 'Vehicles', icon: '◉' },
  { href: '/reservations', label: 'Reservations', icon: '◈' },
  { href: '/clients', label: 'Clients', icon: '◎' },
  { href: '/alerts', label: 'Alerts', icon: '⚠' },
  { href: '/reports', label: 'Reports', icon: '◰' },
];

export default function Sidebar() {
  const pathname = usePathname();

  return (
    <aside className="w-60 bg-white border-r border-gray-200 flex flex-col h-full">
      <div className="px-5 py-4 border-b border-gray-200">
        <h1 className="text-lg font-bold text-gray-900">Fleet Manager</h1>
        <p className="text-xs text-gray-500">Morocco Fleet Platform</p>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1">
        {NAV_ITEMS.map((item) => {
          const active = pathname === item.href || (item.href !== '/' && pathname.startsWith(item.href));
          return (
            <Link
              key={item.href}
              href={item.href}
              className={clsx(
                'flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors',
                active
                  ? 'bg-brand-50 text-brand-700'
                  : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
              )}
            >
              <span className="text-base">{item.icon}</span>
              {item.label}
            </Link>
          );
        })}
      </nav>

      <div className="px-3 py-4 border-t border-gray-200">
        <form action="/api/auth/signout" method="POST">
          <button
            type="submit"
            className="w-full text-left px-3 py-2 text-sm text-gray-600 hover:text-gray-900 rounded-lg hover:bg-gray-100"
          >
            Sign out
          </button>
        </form>
      </div>
    </aside>
  );
}
