/**
 * Injectable TCP server factory for the ingestion service.
 *
 * Accepts Supabase client and EventStore as parameters so integration tests
 * can inject mocks without touching environment variables or the real DB.
 *
 * The production entry point (server.ts) calls createIngestionServer() with
 * the real dependencies.
 */

import net from 'net';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { EventStore } from '@fleet/event-store';
import { parseTeltonikaFrame, isParseError } from './parsers/teltonika.js';
import { handleAVLRecord, registerDevice } from './handlers/telemetry-handler.js';

export interface DeviceLookupResult {
  vehicleId: string;
  tenantId:  string;
}

/**
 * Optional override for device IMEI → vehicle lookup.
 * Defaults to querying the `obd_devices` table in Supabase.
 * Tests can supply a static map for instant, zero-network lookup.
 */
export type DeviceLookupFn = (imei: string) => Promise<DeviceLookupResult | null>;

export interface IngestionServerOptions {
  supabase:     SupabaseClient;
  eventStore:   EventStore;
  deviceLookup?: DeviceLookupFn;
}

export function createIngestionServer(opts: IngestionServerOptions): net.Server {
  const { supabase, eventStore } = opts;

  const deviceLookup: DeviceLookupFn = opts.deviceLookup ?? (async (imei) => {
    const { data: device } = await supabase
      .from('obd_devices')
      .select('vehicle_id, tenant_id: vehicles(tenant_id)')
      .eq('imei', imei)
      .single();

    if (!device?.vehicle_id) return null;
    const tenantId = (device.tenant_id as unknown as { tenant_id: string }).tenant_id;
    return { vehicleId: device.vehicle_id, tenantId };
  });

  const server = net.createServer((socket) => {
    let imei:   string | null = null;
    let rxBuf = Buffer.alloc(0);

    socket.on('data', async (data) => {
      rxBuf = Buffer.concat([rxBuf, data]);

      // ── IMEI handshake ─────────────────────────────────────────────────────
      if (!imei) {
        if (rxBuf.length < 2) return;
        const imeiLength = rxBuf.readUInt16BE(0);
        if (rxBuf.length < 2 + imeiLength) return;

        const candidateImei = rxBuf.slice(2, 2 + imeiLength).toString('ascii');
        rxBuf = rxBuf.slice(2 + imeiLength);

        const lookup = await deviceLookup(candidateImei);
        if (!lookup) {
          socket.write(Buffer.from([0x00])); // reject
          socket.destroy();
          return;
        }

        imei = candidateImei;
        registerDevice(imei, lookup.vehicleId, lookup.tenantId);
        socket.write(Buffer.from([0x01])); // accept
        return;
      }

      // ── AVL data frames ────────────────────────────────────────────────────
      while (rxBuf.length >= 12) {
        const result = parseTeltonikaFrame(rxBuf);

        if (isParseError(result)) {
          rxBuf = Buffer.alloc(0); // discard corrupted data
          break;
        }

        for (const record of result.records) {
          try {
            await handleAVLRecord(record, imei!, eventStore, supabase);
          } catch (err) {
            console.error(`[Ingestion] Error handling AVL record for ${imei}:`, err);
          }
        }

        // ACK: 4-byte record count
        const ack = Buffer.allocUnsafe(4);
        ack.writeUInt32BE(result.records.length, 0);
        socket.write(ack);

        rxBuf = Buffer.alloc(0); // frame fully consumed
      }
    });

    socket.on('error', (err) => {
      console.error(`[Ingestion] Socket error (${imei ?? 'unknown'}):`, err.message);
    });
  });

  return server;
}
