import net from 'net';
import { createClient } from '@supabase/supabase-js';
import { EventStore } from '@fleet/event-store';
import { parseTeltonikaFrame } from './parsers/teltonika.js';
import { handleAVLRecord, registerDevice } from './handlers/telemetry-handler.js';

const PORT = parseInt(process.env.TCP_PORT ?? '5050', 10);
const SUPABASE_URL = process.env.SUPABASE_URL!;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY!;

if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  console.error('[Ingestion] Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);
const eventStore = new EventStore(supabase);

const server = net.createServer(async (socket) => {
  console.log(`[Ingestion] Device connected: ${socket.remoteAddress}:${socket.remotePort}`);

  let imei: string | null = null;
  let buffer = Buffer.alloc(0);

  socket.on('data', async (data) => {
    buffer = Buffer.concat([buffer, data]);

    // First message from device is the IMEI (15 digits, preceded by 2-byte length)
    if (!imei) {
      if (buffer.length < 2) return;
      const imeiLength = buffer.readUInt16BE(0);
      if (buffer.length < 2 + imeiLength) return;

      imei = buffer.slice(2, 2 + imeiLength).toString('ascii');
      buffer = buffer.slice(2 + imeiLength);
      console.log(`[Ingestion] IMEI identified: ${imei}`);

      // Look up vehicle by device IMEI
      const { data: device } = await supabase
        .from('obd_devices')
        .select('vehicle_id, tenant_id: vehicles(tenant_id)')
        .eq('imei', imei)
        .single();

      if (!device || !device.vehicle_id) {
        console.warn(`[Ingestion] No vehicle found for IMEI ${imei}, closing connection`);
        socket.destroy();
        return;
      }

      const tenantId = (device.tenant_id as unknown as { tenant_id: string }).tenant_id;
      registerDevice(imei, device.vehicle_id, tenantId);

      // Acknowledge IMEI with 0x01
      socket.write(Buffer.from([0x01]));
      return;
    }

    // Parse Teltonika Codec 8 frames
    while (buffer.length >= 12) {
      const frame = parseTeltonikaFrame(buffer);
      if (!frame) {
        buffer = Buffer.alloc(0); // discard corrupted data
        break;
      }

      for (const record of frame.records) {
        try {
          await handleAVLRecord(record, imei!, eventStore, supabase);
        } catch (err) {
          console.error(`[Ingestion] Error handling AVL record for ${imei}:`, err);
        }
      }

      // Acknowledge with number of records received
      const ack = Buffer.allocUnsafe(4);
      ack.writeUInt32BE(frame.records.length, 0);
      socket.write(ack);

      // Advance buffer (simplified — real impl should track exact frame bytes consumed)
      buffer = Buffer.alloc(0);
    }
  });

  socket.on('error', (err) => {
    console.error(`[Ingestion] Socket error (${imei ?? 'unknown'}):`, err.message);
  });

  socket.on('close', () => {
    console.log(`[Ingestion] Device disconnected: ${imei ?? 'unknown'}`);
  });
});

server.listen(PORT, () => {
  console.log(`[Ingestion] TCP server listening on port ${PORT}`);
});

server.on('error', (err) => {
  console.error('[Ingestion] Server error:', err);
  process.exit(1);
});

process.on('SIGTERM', () => {
  console.log('[Ingestion] Shutting down...');
  server.close(() => process.exit(0));
});
