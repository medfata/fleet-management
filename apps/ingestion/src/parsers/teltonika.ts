/**
 * Teltonika Codec 8 binary frame parser.
 * Frame structure:
 *   [4 bytes preamble: 0x00000000]
 *   [4 bytes data field length]
 *   [1 byte codec ID: 0x08]
 *   [1 byte number of data 1]
 *   [N x AVL records]
 *   [1 byte number of data 2]
 *   [4 bytes CRC-16]
 */

export interface AVLRecord {
  timestamp: Date;
  priority: number;
  lat: number;
  lng: number;
  altitude: number;
  angle: number;
  satellites: number;
  speed: number;
  ioElements: Map<number, number | bigint>;
}

export interface ParsedFrame {
  codecId: number;
  records: AVLRecord[];
}

const PREAMBLE = 0x00000000;

export function parseTeltonikaFrame(buffer: Buffer): ParsedFrame | null {
  try {
    let offset = 0;

    // Preamble
    const preamble = buffer.readUInt32BE(offset);
    if (preamble !== PREAMBLE) return null;
    offset += 4;

    // Data field length
    const dataLength = buffer.readUInt32BE(offset);
    offset += 4;

    // Codec ID
    const codecId = buffer.readUInt8(offset);
    offset += 1;
    if (codecId !== 0x08) return null;

    // Number of records
    const numRecords = buffer.readUInt8(offset);
    offset += 1;

    const records: AVLRecord[] = [];

    for (let i = 0; i < numRecords; i++) {
      const record = parseAVLRecord(buffer, offset);
      records.push(record.record);
      offset = record.nextOffset;
    }

    return { codecId, records };
  } catch {
    return null;
  }
}

function parseAVLRecord(
  buffer: Buffer,
  offset: number
): { record: AVLRecord; nextOffset: number } {
  // Timestamp (8 bytes, milliseconds since epoch)
  const tsMs = buffer.readBigUInt64BE(offset);
  offset += 8;
  const timestamp = new Date(Number(tsMs));

  // Priority
  const priority = buffer.readUInt8(offset);
  offset += 1;

  // GPS element
  const lngRaw = buffer.readInt32BE(offset); offset += 4;
  const latRaw = buffer.readInt32BE(offset); offset += 4;
  const altitude = buffer.readInt16BE(offset); offset += 2;
  const angle = buffer.readUInt16BE(offset); offset += 2;
  const satellites = buffer.readUInt8(offset); offset += 1;
  const speed = buffer.readUInt16BE(offset); offset += 2;

  const lat = latRaw / 10_000_000;
  const lng = lngRaw / 10_000_000;

  // IO Elements
  const ioElements = new Map<number, number | bigint>();
  const eventId = buffer.readUInt8(offset); offset += 1;
  const totalElements = buffer.readUInt8(offset); offset += 1;

  // 1-byte value IOs
  const count1 = buffer.readUInt8(offset); offset += 1;
  for (let j = 0; j < count1; j++) {
    const id = buffer.readUInt8(offset); offset += 1;
    const value = buffer.readUInt8(offset); offset += 1;
    ioElements.set(id, value);
  }

  // 2-byte value IOs
  const count2 = buffer.readUInt8(offset); offset += 1;
  for (let j = 0; j < count2; j++) {
    const id = buffer.readUInt8(offset); offset += 1;
    const value = buffer.readUInt16BE(offset); offset += 2;
    ioElements.set(id, value);
  }

  // 4-byte value IOs
  const count4 = buffer.readUInt8(offset); offset += 1;
  for (let j = 0; j < count4; j++) {
    const id = buffer.readUInt8(offset); offset += 1;
    const value = buffer.readUInt32BE(offset); offset += 4;
    ioElements.set(id, value);
  }

  // 8-byte value IOs
  const count8 = buffer.readUInt8(offset); offset += 1;
  for (let j = 0; j < count8; j++) {
    const id = buffer.readUInt8(offset); offset += 1;
    const value = buffer.readBigUInt64BE(offset); offset += 8;
    ioElements.set(id, value);
  }

  return {
    record: { timestamp, priority, lat, lng, altitude, angle, satellites, speed, ioElements },
    nextOffset: offset,
  };
}

// Teltonika FMB IO element IDs (partial — add more as needed)
export const IO_IGNITION = 239;         // 1 = on, 0 = off
export const IO_TOTAL_ODOMETER = 16;    // meters
export const IO_FUEL_LEVEL = 48;        // percent (0–100)
export const IO_DTC_CODE = 190;         // fault code
export const IO_SPEED = 24;            // km/h (redundant with GPS speed)
