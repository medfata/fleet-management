/**
 * Teltonika Codec 8 & Codec 8 Extended binary frame parser.
 *
 * Official spec: https://wiki.teltonika-gps.com/view/Codec
 *
 * Frame layout:
 *   [4 bytes]  Preamble: 0x00 0x00 0x00 0x00
 *   [4 bytes]  Data Field Length (from Codec ID byte to Number of Data 2 byte, inclusive)
 *   [1 byte]   Codec ID: 0x08 (Codec 8) | 0x8E (Codec 8 Extended)
 *   [1 byte]   Number of Data 1 (record count)
 *   [N bytes]  AVL Records
 *   [1 byte]   Number of Data 2 (must equal Number of Data 1)
 *   [4 bytes]  CRC-16/IBM over the data field (Codec ID → Number of Data 2)
 *
 * TCP IMEI handshake (before first data frame):
 *   Device → Server:  [2 bytes length BE] [15 bytes IMEI ASCII]
 *   Server → Device:  0x01 (accept) | 0x00 (reject)
 *
 * After data frame received:
 *   Server → Device:  [4 bytes BE] number of records accepted
 */

export const CODEC_8    = 0x08;
export const CODEC_8_EXT = 0x8e;

// ── Well-known IO Element IDs (Teltonika FMB series) ─────────────────────────
export const IO = {
  DIGITAL_INPUT_1:     1,
  DIGITAL_INPUT_2:     2,
  DIGITAL_INPUT_3:     3,
  DIGITAL_OUTPUT_1:    17,
  DIGITAL_OUTPUT_2:    18,
  IGNITION:            239,   // 1-byte: 0 = off, 1 = on
  MOVEMENT:            240,   // 1-byte: 0 = no movement, 1 = moving
  GSM_SIGNAL:          21,    // 1-byte: 0-5
  SLEEP_MODE:          200,   // 1-byte
  GNSS_STATUS:         69,    // 1-byte
  GNSS_PDOP:           181,   // 2-byte (×100)
  GNSS_HDOP:           182,   // 2-byte (×100)
  SPEED_OBD:           24,    // 2-byte km/h (from OBD, higher accuracy than GPS)
  BATTERY_VOLTAGE:     67,    // 2-byte mV
  BATTERY_CURRENT:     68,    // 2-byte mA
  EXTERNAL_VOLTAGE:    66,    // 2-byte mV
  ENGINE_RPM:          36,    // 2-byte
  FUEL_USED_GPS:       12,    // 4-byte mL
  FUEL_RATE_GPS:       13,    // 2-byte mL/100km
  TOTAL_ODOMETER:      16,    // 4-byte meters  ← primary odometer
  FUEL_LEVEL_PERCENT:  89,    // 2-byte (×10 → divide by 10 for %)
  ENGINE_LOAD:         237,   // 1-byte %
  COOLANT_TEMP:        80,    // 1-byte °C (offset -40)
  OBD_OBD2_OBD_VIN:   256,   // 8-byte (Codec 8 Extended)
  // DTC fault codes
  FAULT_CODE_1:        281,   // 4-byte (OBD-II PID)
  FAULT_CODE_2:        282,
  FAULT_CODE_3:        283,
  FAULT_CODE_4:        284,
} as const;

// ── CRC-16/IBM (poly 0x8005, init 0x0000, reflected in & out) ───────────────
function crc16ibm(data: Buffer): number {
  let crc = 0x0000;
  for (let i = 0; i < data.length; i++) {
    crc ^= data[i]!;
    for (let j = 0; j < 8; j++) {
      if (crc & 0x0001) {
        crc = (crc >>> 1) ^ 0xa001; // reflected polynomial
      } else {
        crc >>>= 1;
      }
    }
  }
  return crc & 0xffff;
}

// ── Public types ─────────────────────────────────────────────────────────────
export interface AVLRecord {
  timestamp:   Date;
  priority:    0 | 1 | 2;
  lat:         number;   // decimal degrees
  lng:         number;   // decimal degrees
  altitude:    number;   // metres
  angle:       number;   // 0-359 degrees
  satellites:  number;
  speed:       number;   // km/h
  ioElements:  Map<number, number | bigint>;
  eventIOId:   number;   // 0 = not event-triggered
}

export interface ParsedFrame {
  codecId:    number;
  records:    AVLRecord[];
  crcValid:   boolean;
}

export interface ParseError {
  reason: string;
  offset: number;
}

// ── Main parser ───────────────────────────────────────────────────────────────
export function parseTeltonikaFrame(buf: Buffer): ParsedFrame | ParseError {
  if (buf.length < 12) {
    return { reason: 'Buffer too short (min 12 bytes)', offset: 0 };
  }

  let offset = 0;

  // Preamble
  const preamble = buf.readUInt32BE(offset);
  if (preamble !== 0x00000000) {
    return { reason: `Invalid preamble: 0x${preamble.toString(16)}`, offset };
  }
  offset += 4;

  // Data field length
  const dataFieldLength = buf.readUInt32BE(offset);
  offset += 4;

  if (buf.length < 8 + dataFieldLength + 4) {
    return { reason: 'Buffer shorter than declared data field length', offset };
  }

  // The "data field" is from Codec ID byte to Number of Data 2 byte
  const dataFieldStart = offset; // = 8
  const dataFieldEnd   = offset + dataFieldLength; // exclusive

  // CRC is the 4 bytes after the data field (but Teltonika uses only 2 bytes of it, reading as UInt32)
  const crcInFrame = buf.readUInt32BE(dataFieldEnd);
  const crcData    = buf.slice(dataFieldStart, dataFieldEnd);
  const crcCalc    = crc16ibm(crcData);
  const crcValid   = crcCalc === crcInFrame;

  // Codec ID
  const codecId = buf.readUInt8(offset);
  offset += 1;
  const isExtended = codecId === CODEC_8_EXT;

  if (codecId !== CODEC_8 && codecId !== CODEC_8_EXT) {
    return { reason: `Unsupported Codec ID: 0x${codecId.toString(16)}`, offset };
  }

  // Number of Data 1
  const numRecords = buf.readUInt8(offset);
  offset += 1;

  const records: AVLRecord[] = [];

  for (let i = 0; i < numRecords; i++) {
    const result = parseAVLRecord(buf, offset, isExtended);
    if ('reason' in result) return result;
    records.push(result.record);
    offset = result.nextOffset;
  }

  // Number of Data 2 (should equal numRecords)
  const numRecords2 = buf.readUInt8(offset);
  if (numRecords2 !== numRecords) {
    return { reason: `Number of Data mismatch: ${numRecords} vs ${numRecords2}`, offset };
  }

  return { codecId, records, crcValid };
}

function parseAVLRecord(
  buf: Buffer,
  offset: number,
  isExtended: boolean,
): { record: AVLRecord; nextOffset: number } | ParseError {
  if (offset + 24 > buf.length) {
    return { reason: 'Not enough bytes for AVL record header', offset };
  }

  // Timestamp — 8 bytes, milliseconds since Unix epoch
  const tsHigh = buf.readUInt32BE(offset);
  const tsLow  = buf.readUInt32BE(offset + 4);
  const tsMs   = BigInt(tsHigh) * BigInt(0x100000000) + BigInt(tsLow);
  offset += 8;

  const timestamp = new Date(Number(tsMs));

  // Priority
  const priority = buf.readUInt8(offset) as 0 | 1 | 2;
  offset += 1;

  // GPS element (15 bytes)
  const lngRaw    = buf.readInt32BE(offset);  offset += 4;
  const latRaw    = buf.readInt32BE(offset);  offset += 4;
  const altitude  = buf.readInt16BE(offset);  offset += 2;
  const angle     = buf.readUInt16BE(offset); offset += 2;
  const satellites = buf.readUInt8(offset);   offset += 1;
  const speed     = buf.readUInt16BE(offset); offset += 2;

  const lat = latRaw / 10_000_000;
  const lng = lngRaw / 10_000_000;

  // I/O elements
  const ioElements = new Map<number, number | bigint>();

  let eventIOId: number;
  let totalIOs:  number;

  if (isExtended) {
    eventIOId = buf.readUInt16BE(offset); offset += 2;
    totalIOs  = buf.readUInt16BE(offset); offset += 2;
  } else {
    eventIOId = buf.readUInt8(offset);  offset += 1;
    totalIOs  = buf.readUInt8(offset);  offset += 1;
  }

  // Parse IO groups: 1-byte, 2-byte, 4-byte, 8-byte values
  const sizes = [1, 2, 4, 8] as const;
  for (const size of sizes) {
    let count: number;
    if (isExtended) {
      if (offset + 2 > buf.length) return { reason: 'Buffer overrun reading IO count', offset };
      count = buf.readUInt16BE(offset); offset += 2;
    } else {
      if (offset + 1 > buf.length) return { reason: 'Buffer overrun reading IO count', offset };
      count = buf.readUInt8(offset); offset += 1;
    }

    for (let j = 0; j < count; j++) {
      let ioId: number;
      if (isExtended) {
        if (offset + 2 > buf.length) return { reason: 'Buffer overrun reading IO ID', offset };
        ioId = buf.readUInt16BE(offset); offset += 2;
      } else {
        if (offset + 1 > buf.length) return { reason: 'Buffer overrun reading IO ID', offset };
        ioId = buf.readUInt8(offset); offset += 1;
      }

      if (offset + size > buf.length) return { reason: 'Buffer overrun reading IO value', offset };

      let value: number | bigint;
      switch (size) {
        case 1: value = buf.readUInt8(offset);    break;
        case 2: value = buf.readUInt16BE(offset); break;
        case 4: value = buf.readUInt32BE(offset); break;
        case 8: value = buf.readBigUInt64BE(offset); break;
      }
      ioElements.set(ioId, value);
      offset += size;
    }
  }

  return {
    record: { timestamp, priority, lat, lng, altitude, angle, satellites, speed, ioElements, eventIOId },
    nextOffset: offset,
  };
}

// ── Convenience helpers ───────────────────────────────────────────────────────
export function getOdometerKm(record: AVLRecord): number | undefined {
  const raw = record.ioElements.get(IO.TOTAL_ODOMETER);
  if (raw === undefined) return undefined;
  return Number(raw) / 1000; // metres → km
}

export function getIgnition(record: AVLRecord): boolean {
  return record.ioElements.get(IO.IGNITION) === 1;
}

export function getFuelPercent(record: AVLRecord): number | undefined {
  const raw = record.ioElements.get(IO.FUEL_LEVEL_PERCENT);
  if (raw === undefined) return undefined;
  return Number(raw) / 10; // stored as ×10
}

export function getEngineRpm(record: AVLRecord): number | undefined {
  const raw = record.ioElements.get(IO.ENGINE_RPM);
  if (raw === undefined) return undefined;
  return Number(raw);
}

export function getDtcCodes(record: AVLRecord): number[] {
  return [IO.FAULT_CODE_1, IO.FAULT_CODE_2, IO.FAULT_CODE_3, IO.FAULT_CODE_4]
    .map((id) => record.ioElements.get(id))
    .filter((v): v is number => v !== undefined && Number(v) !== 0)
    .map(Number);
}

export function isParseError(result: ParsedFrame | ParseError): result is ParseError {
  return 'reason' in result;
}

// Re-export CRC so the builder can use the same implementation
export { crc16ibm };
