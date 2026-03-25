'use client';

import { useRef, useEffect, useCallback } from 'react';
import mapboxgl from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import { VehiclePosition } from '@/hooks/useVehiclePositions';

mapboxgl.accessToken = process.env.NEXT_PUBLIC_MAPBOX_TOKEN!;

const STATUS_COLORS: Record<string, string> = {
  available: '#22c55e',
  rented: '#3b82f6',
  maintenance: '#eab308',
  inactive: '#9ca3af',
};

interface Vehicle {
  id: string;
  plate: string;
  make: string;
  model: string;
  status: string;
}

interface Props {
  vehicles: Vehicle[];
  positions: VehiclePosition[];
  onVehicleClick?: (vehicleId: string) => void;
}

export default function FleetMap({ vehicles, positions, onVehicleClick }: Props) {
  const mapContainer = useRef<HTMLDivElement>(null);
  const map = useRef<mapboxgl.Map | null>(null);
  const markers = useRef<Map<string, mapboxgl.Marker>>(new Map());

  // Build a lookup map for vehicle metadata
  const vehicleMap = new Map(vehicles.map((v) => [v.id, v]));

  useEffect(() => {
    if (!mapContainer.current || map.current) return;

    map.current = new mapboxgl.Map({
      container: mapContainer.current,
      style: 'mapbox://styles/mapbox/streets-v12',
      center: [-6.8498, 34.0209], // Rabat, Morocco
      zoom: 6,
    });

    map.current.addControl(new mapboxgl.NavigationControl(), 'top-right');

    return () => {
      map.current?.remove();
      map.current = null;
    };
  }, []);

  // Update markers when positions change
  useEffect(() => {
    if (!map.current) return;

    for (const pos of positions) {
      const vehicle = vehicleMap.get(pos.vehicle_id);
      const color = STATUS_COLORS[vehicle?.status ?? 'available'];

      if (markers.current.has(pos.vehicle_id)) {
        // Update existing marker position
        markers.current.get(pos.vehicle_id)!.setLngLat([pos.lng, pos.lat]);
      } else {
        // Create new marker
        const el = document.createElement('div');
        el.className = 'vehicle-marker';
        el.style.cssText = `
          width: 32px; height: 32px; border-radius: 50%;
          background: ${color}; border: 3px solid white;
          box-shadow: 0 2px 8px rgba(0,0,0,0.3);
          cursor: pointer; display: flex; align-items: center; justify-content: center;
          font-size: 14px;
        `;
        el.textContent = '🚗';

        if (onVehicleClick) {
          el.addEventListener('click', () => onVehicleClick(pos.vehicle_id));
        }

        const popup = new mapboxgl.Popup({ offset: 25 }).setHTML(`
          <div style="font-family: sans-serif; font-size: 13px; min-width: 140px;">
            <strong>${vehicle?.plate ?? 'Unknown'}</strong><br>
            ${vehicle?.make ?? ''} ${vehicle?.model ?? ''}<br>
            <span style="color: #6b7280;">Speed: ${pos.speed_kmh} km/h</span><br>
            <span style="color: ${pos.ignition_on ? '#22c55e' : '#9ca3af'}">
              ${pos.ignition_on ? '● Ignition ON' : '○ Ignition OFF'}
            </span>
          </div>
        `);

        const marker = new mapboxgl.Marker(el)
          .setLngLat([pos.lng, pos.lat])
          .setPopup(popup)
          .addTo(map.current!);

        markers.current.set(pos.vehicle_id, marker);
      }
    }
  }, [positions]);

  return (
    <div ref={mapContainer} className="w-full h-full rounded-xl overflow-hidden" />
  );
}
