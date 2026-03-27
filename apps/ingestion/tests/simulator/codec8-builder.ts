/**
 * Teltonika Codec 8 binary frame builder (encoder).
 *
 * Produces byte-exact frames that match the official Teltonika specification.
 * Used exclusively by the virtual OBD simulator and unit tests.
 *
 * Spec: https://wiki.teltonika-gps.com/view/Codec
 */

import { crc16ibm, IO, CODEC_8, CODEC_8_EXT } from '../../src/parsers/teltonika.js';

// ── IO element descriptor ────────────────────────────────────────────────────
export type IOSize = 1 | 2 | 4 | 8;

export interface IOElement {
  id:    number;
  size:  IOSize;
  value: number | bigint;
}

// ── AVL record input ─────────────────────────────────────────────────────────
export interface AVLRecordInput {
  timestamp:   Date;
  priority?:   0 | 1 | 2;     // default 0
  lat:         number;          // decimal degrees
  lng:         number;          // decimal degrees
  altitude?:   number;          // metres (default 0)
  angle?:      number;          // 0-359 (default 0)
  satellites?: number;          // default 8
  speed?:      number;          // km/h (default 0)
  eventIOId?:  number;          // default 0
  ioElements?: IOElement[];
}

// ── IMEI frame builder ───────────────────────────────────────────────────────
export function buildIMEIFrame(imei: string): Buffer {
  if (imei.length !== 15) throw new Error(`IMEI must be 15 digits, got ${imei.length}`);
  const buf = Buffer.allocUnsafe(2 + 15);
  buf.writeUInt16BE(15, 0);
  buf.write(imei, 2, 'ascii');
  return buf;
}

// ── Single AVL record builder ─────────────────────────────────────────────────
// extended=true → Codec 8 Extended: 2-byte IO IDs and counts (supports IDs > 255)
function buildAVLRecord(rec: AVLRecordInput, extended: boolean): Buffer {
  const ios = rec.ioElements ?? [];

  // Group IOs by size
  const bySize: Map<IOSize, IOElement[]> = new Map([
    [1, []], [2, []], [4, []], [8, []],
  ]);
  for (const io of ios) {
    bySize.get(io.size)!.push(io);
  }

  const totalIOs = ios.length;
  const idBytes  = extended ? 2 : 1; // IO ID width
  const cntBytes = extended ? 2 : 1; // count field width

  // event IO ID (idBytes) + total count (cntBytes) + 4× [count(cntBytes) + elements(idBytes + size)]
  let ioBytes = idBytes + cntBytes;
  for (const [size, elements] of bySize) {
    ioBytes += cntBytes + elements.length * (idBytes + size);
  }

  const recBuf = Buffer.allocUnsafe(
    8 +   // timestamp
    1 +   // priority
    15 +  // GPS element
    ioBytes
  );

  let offset = 0;

  // Timestamp (ms since epoch, as 8-byte big-endian)
  const tsMs = BigInt(rec.timestamp.getTime());
  recBuf.writeUInt32BE(Number(tsMs >> BigInt(32)), offset);       offset += 4;
  recBuf.writeUInt32BE(Number(tsMs & BigInt(0xffffffff)), offset); offset += 4;

  // Priority
  recBuf.writeUInt8(rec.priority ?? 0, offset); offset += 1;

  // GPS element
  recBuf.writeInt32BE(Math.round(rec.lng * 10_000_000), offset);  offset += 4;
  recBuf.writeInt32BE(Math.round(rec.lat * 10_000_000), offset);  offset += 4;
  recBuf.writeInt16BE(rec.altitude ?? 0, offset);                 offset += 2;
  recBuf.writeUInt16BE(rec.angle ?? 0, offset);                   offset += 2;
  recBuf.writeUInt8(rec.satellites ?? 8, offset);                 offset += 1;
  recBuf.writeUInt16BE(rec.speed ?? 0, offset);                   offset += 2;

  // IO section header
  const eventIOId = rec.eventIOId ?? 0;
  if (extended) {
    recBuf.writeUInt16BE(eventIOId, offset); offset += 2;
    recBuf.writeUInt16BE(totalIOs,  offset); offset += 2;
  } else {
    recBuf.writeUInt8(eventIOId, offset); offset += 1;
    recBuf.writeUInt8(totalIOs,  offset); offset += 1;
  }

  for (const [size, elements] of bySize) {
    if (extended) {
      recBuf.writeUInt16BE(elements.length, offset); offset += 2;
    } else {
      recBuf.writeUInt8(elements.length, offset); offset += 1;
    }
    for (const el of elements) {
      if (extended) {
        recBuf.writeUInt16BE(el.id, offset); offset += 2;
      } else {
        recBuf.writeUInt8(el.id, offset); offset += 1;
      }
      switch (size) {
        case 1: recBuf.writeUInt8(Number(el.value), offset);       break;
        case 2: recBuf.writeUInt16BE(Number(el.value), offset);    break;
        case 4: recBuf.writeUInt32BE(Number(el.value), offset);    break;
        case 8: recBuf.writeBigUInt64BE(BigInt(el.value), offset); break;
      }
      offset += size;
    }
  }

  return recBuf.slice(0, offset);
}

/** Returns true if any IO element ID or eventIOId requires Codec 8 Extended (>255). */
function needsExtended(records: AVLRecordInput[]): boolean {
  return records.some((rec) =>
    (rec.eventIOId !== undefined && rec.eventIOId > 255) ||
    (rec.ioElements ?? []).some((io) => io.id > 255)
  );
}

// ── Full Codec 8 / Codec 8 Extended frame builder ─────────────────────────────
export function buildCodec8Frame(records: AVLRecordInput[]): Buffer {
  if (records.length === 0) throw new Error('Frame must contain at least 1 record');
  if (records.length > 255) throw new Error('Codec 8 supports max 255 records per frame');

  const extended   = needsExtended(records);
  const codecId    = extended ? CODEC_8_EXT : CODEC_8;
  const avlBuffers = records.map((r) => buildAVLRecord(r, extended));
  const avlTotal   = avlBuffers.reduce((sum, b) => sum + b.length, 0);

  // Data field = Codec ID (1) + N1 (1) + AVL records + N2 (1)
  const dataFieldLength = 1 + 1 + avlTotal + 1;
  const frameLength     = 4 + 4 + dataFieldLength + 4; // preamble + length + data + CRC

  const frame = Buffer.allocUnsafe(frameLength);
  let offset = 0;

  // Preamble
  frame.writeUInt32BE(0x00000000, offset); offset += 4;

  // Data field length
  frame.writeUInt32BE(dataFieldLength, offset); offset += 4;

  const dataFieldStart = offset;

  // Codec ID
  frame.writeUInt8(codecId, offset); offset += 1;

  // Number of Data 1
  frame.writeUInt8(records.length, offset); offset += 1;

  // AVL records
  for (const avlBuf of avlBuffers) {
    avlBuf.copy(frame, offset);
    offset += avlBuf.length;
  }

  // Number of Data 2
  frame.writeUInt8(records.length, offset); offset += 1;

  const dataFieldEnd = offset;

  // CRC-16/IBM over the data field
  const crc = crc16ibm(frame.slice(dataFieldStart, dataFieldEnd));
  frame.writeUInt32BE(crc, offset); // written as 4 bytes, upper 2 bytes = 0

  return frame;
}

// ── Standard IO helpers ───────────────────────────────────────────────────────
export function ignitionIO(on: boolean): IOElement {
  return { id: IO.IGNITION, size: 1, value: on ? 1 : 0 };
}

export function movementIO(moving: boolean): IOElement {
  return { id: IO.MOVEMENT, size: 1, value: moving ? 1 : 0 };
}

export function odometerIO(km: number): IOElement {
  // Total odometer stored in metres
  return { id: IO.TOTAL_ODOMETER, size: 4, value: Math.round(km * 1000) };
}

export function fuelIO(percent: number): IOElement {
  // Fuel level stored as ×10 percentage
  return { id: IO.FUEL_LEVEL_PERCENT, size: 2, value: Math.round(percent * 10) };
}

export function rpmIO(rpm: number): IOElement {
  return { id: IO.ENGINE_RPM, size: 2, value: rpm };
}

export function externalVoltageIO(mv: number): IOElement {
  return { id: IO.EXTERNAL_VOLTAGE, size: 2, value: mv };
}

export function dtcIO(slotIndex: 1 | 2 | 3 | 4, code: number): IOElement {
  const ids: Record<number, number> = {
    1: IO.FAULT_CODE_1,
    2: IO.FAULT_CODE_2,
    3: IO.FAULT_CODE_3,
    4: IO.FAULT_CODE_4,
  };
  return { id: ids[slotIndex]!, size: 4, value: code };
}

export function speedOBDIO(kmh: number): IOElement {
  return { id: IO.SPEED_OBD, size: 2, value: kmh };
}
