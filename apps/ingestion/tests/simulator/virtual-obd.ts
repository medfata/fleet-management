/**
 * Virtual OBD Device — mimics a Teltonika FMB120/FMB140 device over TCP.
 *
 * Behaviour sequence:
 *   1. Connect to TCP server
 *   2. Send IMEI handshake
 *   3. Wait for 0x01 ACK
 *   4. Send Codec 8 data frames according to a Scenario
 *   5. Wait for 4-byte record-count ACK after each frame
 *   6. Disconnect
 *
 * The device is fully controllable via the Scenario API so tests can
 * inject exactly the packet sequence they want to validate.
 */

import net from 'net';
import { EventEmitter } from 'events';
import {
  buildIMEIFrame,
  buildCodec8Frame,
  ignitionIO,
  movementIO,
  odometerIO,
  fuelIO,
  rpmIO,
  externalVoltageIO,
  dtcIO,
  speedOBDIO,
  type AVLRecordInput,
  type IOElement,
} from './codec8-builder.js';
import { IO } from '../../src/parsers/teltonika.js';

// ── Types ─────────────────────────────────────────────────────────────────────
export interface VirtualOBDOptions {
  host:    string;
  port:    number;
  imei:    string;
  /** How long to wait for server ACK before timing out (ms). Default: 3000 */
  ackTimeout?: number;
}

export interface SendResult {
  sent:         number;   // records sent
  acknowledged: number;   // records server confirmed
}

export type OBDEvent =
  | { type: 'connected' }
  | { type: 'imei_accepted' }
  | { type: 'imei_rejected' }
  | { type: 'ack'; records: number }
  | { type: 'disconnected' }
  | { type: 'error'; error: Error };

// ── VirtualOBD ────────────────────────────────────────────────────────────────
export class VirtualOBD extends EventEmitter {
  private socket:   net.Socket | null = null;
  private rxBuffer: Buffer = Buffer.alloc(0);
  private pendingAck: ((n: number) => void) | null = null;
  private imeiAckResolver: ((accepted: boolean) => void) | null = null;
  private opts: Required<VirtualOBDOptions>;

  constructor(opts: VirtualOBDOptions) {
    super();
    this.opts = { ackTimeout: 3000, ...opts };
  }

  // ── Public API ─────────────────────────────────────────────────────────────
  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.socket = new net.Socket();

      this.socket.on('data', (data) => this._onData(data));
      this.socket.on('error', (err) => {
        this.emit('error', err as Error);
        reject(err);
      });
      this.socket.on('close', () => this.emit('disconnected'));

      this.socket.connect(this.opts.port, this.opts.host, () => {
        this.emit('connected');
        resolve();
      });
    });
  }

  sendIMEI(): Promise<boolean> {
    return new Promise((resolve, reject) => {
      const frame = buildIMEIFrame(this.opts.imei);
      this.imeiAckResolver = resolve;
      setTimeout(() => {
        if (this.imeiAckResolver) {
          this.imeiAckResolver = null;
          reject(new Error('IMEI ACK timeout'));
        }
      }, this.opts.ackTimeout);
      this.socket!.write(frame);
    });
  }

  /** Send a Codec 8 frame containing the given records. Returns server ACK count. */
  sendRecords(records: AVLRecordInput[]): Promise<SendResult> {
    return new Promise((resolve, reject) => {
      const frame = buildCodec8Frame(records);

      const timer = setTimeout(() => {
        this.pendingAck = null;
        reject(new Error(`ACK timeout after sending ${records.length} records`));
      }, this.opts.ackTimeout);

      this.pendingAck = (acknowledged) => {
        clearTimeout(timer);
        resolve({ sent: records.length, acknowledged });
      };

      this.socket!.write(frame);
    });
  }

  disconnect(): void {
    this.socket?.destroy();
  }

  // ── Internal data handler ──────────────────────────────────────────────────
  private _onData(data: Buffer): void {
    this.rxBuffer = Buffer.concat([this.rxBuffer, data]);

    // IMEI response: 1 byte
    if (this.imeiAckResolver && this.rxBuffer.length >= 1) {
      const accepted = this.rxBuffer[0] === 0x01;
      this.rxBuffer = this.rxBuffer.slice(1);
      const resolver = this.imeiAckResolver;
      this.imeiAckResolver = null;
      this.emit(accepted ? 'imei_accepted' : 'imei_rejected');
      resolver(accepted);
      return;
    }

    // Data ACK: 4 bytes (record count)
    if (this.pendingAck && this.rxBuffer.length >= 4) {
      const count = this.rxBuffer.readUInt32BE(0);
      this.rxBuffer = this.rxBuffer.slice(4);
      this.emit('ack', count);
      const handler = this.pendingAck;
      this.pendingAck = null;
      handler(count);
    }
  }
}

// ── Scenario helpers ───────────────────────────────────────────────────────────
/**
 * Interpolate a GPS route between two points.
 * Returns `steps` intermediate coordinates.
 */
export function interpolateRoute(
  start: { lat: number; lng: number },
  end:   { lat: number; lng: number },
  steps: number,
): Array<{ lat: number; lng: number }> {
  return Array.from({ length: steps }, (_, i) => {
    const t = i / (steps - 1);
    return {
      lat: start.lat + (end.lat - start.lat) * t,
      lng: start.lng + (end.lng - start.lng) * t,
    };
  });
}

/**
 * Build a sequence of AVL records representing a complete trip:
 * ignition on → driving → ignition off
 */
export interface TripScenario {
  startTime:       Date;
  route:           Array<{ lat: number; lng: number }>;
  intervalSeconds: number;   // seconds between pings
  speedKmh:        number;
  startOdometerKm: number;
  fuelStartPct:    number;   // 0–100
  fuelEndPct:      number;
}

export function buildTripRecords(scenario: TripScenario): AVLRecordInput[] {
  const { route, startTime, intervalSeconds, speedKmh, startOdometerKm, fuelStartPct, fuelEndPct } = scenario;
  const records: AVLRecordInput[] = [];

  const fuelStep = (fuelEndPct - fuelStartPct) / Math.max(1, route.length - 1);
  const odometerStepKm = (speedKmh * intervalSeconds) / 3600;

  for (let i = 0; i < route.length; i++) {
    const { lat, lng } = route[i]!;
    const timestamp     = new Date(startTime.getTime() + i * intervalSeconds * 1000);
    const odometerKm    = startOdometerKm + i * odometerStepKm;
    const fuelPct       = fuelStartPct + i * fuelStep;
    const isFirst       = i === 0;
    const isLast        = i === route.length - 1;
    const ignitionOn    = !isLast; // turn off ignition on last point
    const moving        = !isFirst && !isLast;

    records.push({
      timestamp,
      lat,
      lng,
      speed:    moving ? speedKmh : 0,
      priority: isFirst || isLast ? 1 : 0,
      ioElements: [
        ignitionIO(ignitionOn),
        movementIO(moving),
        odometerIO(odometerKm),
        fuelIO(fuelPct),
        rpmIO(ignitionOn ? (moving ? 1800 : 800) : 0),
        externalVoltageIO(13_800),  // 13.8 V battery
      ],
    });
  }

  return records;
}

/**
 * Build a record with an engine fault DTC code injected.
 */
export function buildFaultRecord(
  base: Omit<AVLRecordInput, 'ioElements'>,
  dtcCode: number,
  additionalIOs: IOElement[] = [],
): AVLRecordInput {
  return {
    ...base,
    priority: 2,  // high priority for fault events
    ioElements: [
      ignitionIO(true),
      movementIO(false),
      dtcIO(1, dtcCode),
      ...additionalIOs,
    ],
    eventIOId: IO.FAULT_CODE_1,
  };
}

// ── Named Moroccan GPS routes (for realistic test scenarios) ─────────────────
export const ROUTES = {
  /** Casablanca city center → Mohammed V Airport */
  CASA_TO_AIRPORT: {
    start: { lat: 33.5731, lng: -7.5898 },
    end:   { lat: 33.3675, lng: -7.5898 },
  },
  /** Rabat city center → Salé */
  RABAT_TO_SALE: {
    start: { lat: 34.0209, lng: -6.8413 },
    end:   { lat: 34.0381, lng: -6.7927 },
  },
  /** Marrakech medina → Ménara Airport */
  MARRAKECH_TO_AIRPORT: {
    start: { lat: 31.6295, lng: -7.9811 },
    end:   { lat: 31.6069, lng: -8.0363 },
  },
  /** Tangier port → city center */
  TANGIER_PORT_TO_CENTER: {
    start: { lat: 35.7797, lng: -5.8098 },
    end:   { lat: 35.7691, lng: -5.7998 },
  },
} as const;

// Re-export IO for convenience in tests
export { IO } from '../../src/parsers/teltonika.js';
