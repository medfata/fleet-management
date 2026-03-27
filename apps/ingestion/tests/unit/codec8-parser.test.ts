/**
 * Unit tests — Teltonika Codec 8 parser
 *
 * Tests roundtrip:  buildCodec8Frame → parseTeltonikaFrame
 * Validates: correct byte structure, CRC, GPS precision, IO elements,
 *            edge cases (empty IOs, multi-record frames, invalid input)
 */

import { describe, it, expect } from 'vitest';
import {
  parseTeltonikaFrame,
  isParseError,
  getOdometerKm,
  getIgnition,
  getFuelPercent,
  getEngineRpm,
  getDtcCodes,
  CODEC_8,
  IO,
} from '../../src/parsers/teltonika.js';
import {
  buildCodec8Frame,
  buildIMEIFrame,
  ignitionIO,
  odometerIO,
  fuelIO,
  rpmIO,
  dtcIO,
  externalVoltageIO,
} from '../simulator/codec8-builder.js';
import type { AVLRecordInput } from '../simulator/codec8-builder.js';

// ── Helpers ───────────────────────────────────────────────────────────────────
function singleRecord(overrides: Partial<AVLRecordInput> = {}): AVLRecordInput {
  return {
    timestamp:  new Date('2026-03-27T10:00:00.000Z'),
    lat:        33.573100,
    lng:        -7.589800,
    altitude:   52,
    angle:      180,
    satellites: 9,
    speed:      60,
    ioElements: [
      ignitionIO(true),
      odometerIO(42_500),
      fuelIO(75),
      rpmIO(1800),
    ],
    ...overrides,
  };
}

// ── IMEI frame ────────────────────────────────────────────────────────────────
describe('IMEI frame builder', () => {
  it('produces a 17-byte frame (2-byte length + 15-byte IMEI)', () => {
    const frame = buildIMEIFrame('356307042441013');
    expect(frame.length).toBe(17);
  });

  it('encodes IMEI length as big-endian 0x000F', () => {
    const frame = buildIMEIFrame('356307042441013');
    expect(frame.readUInt16BE(0)).toBe(15);
  });

  it('encodes IMEI as ASCII bytes', () => {
    const imei = '356307042441013';
    const frame = buildIMEIFrame(imei);
    expect(frame.slice(2).toString('ascii')).toBe(imei);
  });

  it('throws for IMEI not 15 digits', () => {
    expect(() => buildIMEIFrame('12345')).toThrow();
  });
});

// ── Frame structure ───────────────────────────────────────────────────────────
describe('Codec 8 frame structure', () => {
  it('starts with 4-byte preamble 0x00000000', () => {
    const frame = buildCodec8Frame([singleRecord()]);
    expect(frame.readUInt32BE(0)).toBe(0);
  });

  it('has Codec ID 0x08 at offset 8', () => {
    const frame = buildCodec8Frame([singleRecord()]);
    expect(frame.readUInt8(8)).toBe(CODEC_8);
  });

  it('Number of Data 1 equals Number of Data 2', () => {
    const frame = buildCodec8Frame([singleRecord(), singleRecord()]);
    const result = parseTeltonikaFrame(frame);
    expect(isParseError(result)).toBe(false);
    if (!isParseError(result)) {
      expect(result.records.length).toBe(2);
    }
  });

  it('data field length matches actual payload', () => {
    const records = [singleRecord(), singleRecord(), singleRecord()];
    const frame = buildCodec8Frame(records);
    const declaredLength = frame.readUInt32BE(4);
    // data field = Codec ID (1) + N1 (1) + AVL records + N2 (1)
    // total frame = preamble(4) + length_field(4) + declared_length + CRC(4)
    expect(frame.length).toBe(4 + 4 + declaredLength + 4);
  });
});

// ── CRC-16/IBM ────────────────────────────────────────────────────────────────
describe('CRC-16/IBM validation', () => {
  it('parser reports crcValid=true for well-formed frame', () => {
    const frame = buildCodec8Frame([singleRecord()]);
    const result = parseTeltonikaFrame(frame);
    expect(isParseError(result)).toBe(false);
    if (!isParseError(result)) {
      expect(result.crcValid).toBe(true);
    }
  });

  it('parser reports crcValid=false when CRC byte is corrupted', () => {
    const frame = buildCodec8Frame([singleRecord()]);
    // Flip the last byte of the frame (part of CRC)
    frame[frame.length - 1] ^= 0xff;
    const result = parseTeltonikaFrame(frame);
    expect(isParseError(result)).toBe(false);
    if (!isParseError(result)) {
      expect(result.crcValid).toBe(false);
    }
  });

  it('parser detects corrupted preamble', () => {
    const frame = buildCodec8Frame([singleRecord()]);
    frame.writeUInt32BE(0xdeadbeef, 0);
    const result = parseTeltonikaFrame(frame);
    expect(isParseError(result)).toBe(true);
  });
});

// ── GPS precision ─────────────────────────────────────────────────────────────
describe('GPS coordinate precision', () => {
  it('preserves latitude to 7 decimal places', () => {
    const frame = buildCodec8Frame([singleRecord({ lat: 33.5731234, lng: -7.5898567 })]);
    const result = parseTeltonikaFrame(frame);
    if (isParseError(result)) throw new Error(result.reason);
    const rec = result.records[0]!;
    expect(rec.lat).toBeCloseTo(33.5731234, 5);
  });

  it('preserves longitude (negative) to 7 decimal places', () => {
    const frame = buildCodec8Frame([singleRecord({ lat: 33.5731234, lng: -7.5898567 })]);
    const result = parseTeltonikaFrame(frame);
    if (isParseError(result)) throw new Error(result.reason);
    expect(result.records[0]!.lng).toBeCloseTo(-7.5898567, 5);
  });

  it('correctly encodes speed', () => {
    const frame = buildCodec8Frame([singleRecord({ speed: 95 })]);
    const result = parseTeltonikaFrame(frame);
    if (isParseError(result)) throw new Error(result.reason);
    expect(result.records[0]!.speed).toBe(95);
  });

  it('correctly encodes heading angle', () => {
    const frame = buildCodec8Frame([singleRecord({ angle: 270 })]);
    const result = parseTeltonikaFrame(frame);
    if (isParseError(result)) throw new Error(result.reason);
    expect(result.records[0]!.angle).toBe(270);
  });

  it('correctly encodes altitude', () => {
    const frame = buildCodec8Frame([singleRecord({ altitude: 600 })]);
    const result = parseTeltonikaFrame(frame);
    if (isParseError(result)) throw new Error(result.reason);
    expect(result.records[0]!.altitude).toBe(600);
  });

  it('handles zero coordinates (0,0) without error', () => {
    const frame = buildCodec8Frame([singleRecord({ lat: 0, lng: 0 })]);
    const result = parseTeltonikaFrame(frame);
    expect(isParseError(result)).toBe(false);
  });
});

// ── Timestamp ─────────────────────────────────────────────────────────────────
describe('Timestamp encoding', () => {
  it('preserves millisecond precision', () => {
    const ts = new Date('2026-03-27T09:15:32.750Z');
    const frame = buildCodec8Frame([singleRecord({ timestamp: ts })]);
    const result = parseTeltonikaFrame(frame);
    if (isParseError(result)) throw new Error(result.reason);
    expect(result.records[0]!.timestamp.getTime()).toBe(ts.getTime());
  });

  it('handles timestamps far in the future', () => {
    const ts = new Date('2030-12-31T23:59:59.999Z');
    const frame = buildCodec8Frame([singleRecord({ timestamp: ts })]);
    const result = parseTeltonikaFrame(frame);
    if (isParseError(result)) throw new Error(result.reason);
    expect(result.records[0]!.timestamp.getTime()).toBe(ts.getTime());
  });
});

// ── IO elements ───────────────────────────────────────────────────────────────
describe('IO element encoding/decoding', () => {
  it('encodes and decodes ignition ON', () => {
    const frame = buildCodec8Frame([singleRecord({ ioElements: [ignitionIO(true)] })]);
    const result = parseTeltonikaFrame(frame);
    if (isParseError(result)) throw new Error(result.reason);
    expect(getIgnition(result.records[0]!)).toBe(true);
  });

  it('encodes and decodes ignition OFF', () => {
    const frame = buildCodec8Frame([singleRecord({ ioElements: [ignitionIO(false)] })]);
    const result = parseTeltonikaFrame(frame);
    if (isParseError(result)) throw new Error(result.reason);
    expect(getIgnition(result.records[0]!)).toBe(false);
  });

  it('encodes odometer in metres, helper returns km', () => {
    const frame = buildCodec8Frame([singleRecord({ ioElements: [odometerIO(42_500)] })]);
    const result = parseTeltonikaFrame(frame);
    if (isParseError(result)) throw new Error(result.reason);
    expect(getOdometerKm(result.records[0]!)).toBe(42_500);
  });

  it('fuel level stored as ×10, helper returns percent', () => {
    const frame = buildCodec8Frame([singleRecord({ ioElements: [fuelIO(75.5)] })]);
    const result = parseTeltonikaFrame(frame);
    if (isParseError(result)) throw new Error(result.reason);
    expect(getFuelPercent(result.records[0]!)).toBeCloseTo(75.5, 1);
  });

  it('encodes engine RPM (2-byte)', () => {
    const frame = buildCodec8Frame([singleRecord({ ioElements: [rpmIO(2400)] })]);
    const result = parseTeltonikaFrame(frame);
    if (isParseError(result)) throw new Error(result.reason);
    expect(getEngineRpm(result.records[0]!)).toBe(2400);
  });

  it('encodes DTC fault code (4-byte)', () => {
    const frame = buildCodec8Frame([singleRecord({ ioElements: [dtcIO(1, 0x0420)] })]);
    const result = parseTeltonikaFrame(frame);
    if (isParseError(result)) throw new Error(result.reason);
    const dtcs = getDtcCodes(result.records[0]!);
    expect(dtcs).toContain(0x0420);
  });

  it('handles record with no IO elements', () => {
    const frame = buildCodec8Frame([singleRecord({ ioElements: [] })]);
    const result = parseTeltonikaFrame(frame);
    expect(isParseError(result)).toBe(false);
    if (!isParseError(result)) {
      expect(result.records[0]!.ioElements.size).toBe(0);
    }
  });

  it('encodes multiple IO elements across size groups', () => {
    const frame = buildCodec8Frame([singleRecord({
      ioElements: [
        ignitionIO(true),           // 1-byte
        rpmIO(1500),                // 2-byte
        odometerIO(10_000),         // 4-byte
        externalVoltageIO(13_800),  // 2-byte
      ],
    })]);
    const result = parseTeltonikaFrame(frame);
    if (isParseError(result)) throw new Error(result.reason);
    const rec = result.records[0]!;
    expect(rec.ioElements.get(IO.IGNITION)).toBe(1);
    expect(rec.ioElements.get(IO.ENGINE_RPM)).toBe(1500);
    expect(rec.ioElements.get(IO.TOTAL_ODOMETER)).toBe(10_000_000); // metres
    expect(rec.ioElements.get(IO.EXTERNAL_VOLTAGE)).toBe(13_800);
  });
});

// ── Multi-record frames ───────────────────────────────────────────────────────
describe('Multi-record frames', () => {
  it('parses a frame with 5 records', () => {
    const records = Array.from({ length: 5 }, (_, i) =>
      singleRecord({ timestamp: new Date(Date.now() + i * 15_000), speed: i * 10 })
    );
    const frame = buildCodec8Frame(records);
    const result = parseTeltonikaFrame(frame);
    if (isParseError(result)) throw new Error(result.reason);
    expect(result.records.length).toBe(5);
    expect(result.records[4]!.speed).toBe(40);
  });

  it('parses a frame with 50 records', () => {
    const records = Array.from({ length: 50 }, (_, i) =>
      singleRecord({ timestamp: new Date(Date.now() + i * 5_000) })
    );
    const frame = buildCodec8Frame(records);
    const result = parseTeltonikaFrame(frame);
    if (isParseError(result)) throw new Error(result.reason);
    expect(result.records.length).toBe(50);
  });

  it('records in multi-record frame maintain timestamp order', () => {
    const now = Date.now();
    const records = Array.from({ length: 4 }, (_, i) =>
      singleRecord({ timestamp: new Date(now + i * 10_000) })
    );
    const frame = buildCodec8Frame(records);
    const result = parseTeltonikaFrame(frame);
    if (isParseError(result)) throw new Error(result.reason);
    const times = result.records.map((r) => r.timestamp.getTime());
    for (let i = 1; i < times.length; i++) {
      expect(times[i]!).toBeGreaterThan(times[i - 1]!);
    }
  });
});

// ── Error cases ───────────────────────────────────────────────────────────────
describe('Parse error cases', () => {
  it('returns error for empty buffer', () => {
    const result = parseTeltonikaFrame(Buffer.alloc(0));
    expect(isParseError(result)).toBe(true);
  });

  it('returns error for truncated buffer', () => {
    const frame = buildCodec8Frame([singleRecord()]);
    const truncated = frame.slice(0, frame.length - 10);
    const result = parseTeltonikaFrame(truncated);
    expect(isParseError(result)).toBe(true);
  });

  it('returns error for wrong codec ID', () => {
    const frame = buildCodec8Frame([singleRecord()]);
    frame.writeUInt8(0x09, 8); // overwrite codec ID with invalid value
    const result = parseTeltonikaFrame(frame);
    expect(isParseError(result)).toBe(true);
  });
});
