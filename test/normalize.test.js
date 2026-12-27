// The real adapter's translation step: SmartSpectra Metrics packet -> game events.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createNormalizer, faceFromLandmarks, tsToMs } from '../src/signals/normalize.js';
import { Metrics } from '@smartspectra/node-sdk/messages';

const us = (ms) => 1_800_000_000_000_000 + ms * 1000; // epoch microseconds, like the SDK

function packet(ms) {
  const pts = Array.from({ length: 478 }, (_, i) => ({ x: 300 + (i % 20), y: 200 + (i % 30) }));
  pts[33] = { x: 250, y: 300 }; pts[263] = { x: 390, y: 300 }; pts[10] = { x: 320, y: 180 }; pts[152] = { x: 320, y: 480 };
  pts[13] = { x: 320, y: 400 }; pts[14] = { x: 320, y: 406 }; pts[0] = { x: 320, y: 390 }; pts[17] = { x: 320, y: 420 };
  pts[61] = { x: 285, y: 402 }; pts[291] = { x: 355, y: 402 }; pts[1] = { x: 320, y: 350 };
  return {
    breathing: { upperTrace: [{ value: 0.5, timestamp: us(ms) }, { value: 0.6, timestamp: us(ms + 33) }],
      lowerTrace: [{ value: 0.2, timestamp: us(ms) }], rate: [{ value: 14, confidence: 60, stable: true, timestamp: us(ms) }] },
    cardio: { pulseRate: [{ value: 72, confidence: 70, stable: true, timestamp: us(ms) }],
      arterialPressureTrace: [{ value: 0.1, timestamp: us(ms) }], hrv: [{ rmssd: 40, sdnn: 50, confidence: 55, stable: true, timestamp: us(ms) }] },
    face: { blinking: [{ detected: true, timestamp: us(ms) }], talking: [{ detected: false, timestamp: us(ms) }],
      expression: [{ timestamp: us(ms), scores: [{ type: 5, confidence: 80 }, { type: 6, confidence: 15 }] }],
      landmarks: [{ timestamp: us(ms), value: pts }] },
  };
}

test('a real protobuf Metrics packet round-trips into game events', () => {
  // encode with the SDK's own generated class, then decode: the same bytes the SDK would hand us
  const bytes = Metrics.encode(Metrics.fromObject(packet(0))).finish();
  const ev = createNormalizer().push(Metrics.decode(bytes));
  const kinds = ev.map((e) => e.kind).sort();
  assert.deepEqual([...new Set(kinds)], ['blink', 'breath', 'breathRate', 'expr', 'face', 'hrv', 'pulse', 'pulseTrace', 'talk']);
  const get = (k) => ev.find((e) => e.kind === k);
  assert.equal(Math.round(get('pulse').value), 72);
  assert.equal(get('blink').on, true);
  assert.equal(get('talk').on, false);
  assert.equal(Math.round(get('expr').scores.happy), 80);
  assert.ok(Math.abs(get('breath').abdomen - 0.2) < 1e-6);
  assert.ok(Math.abs(get('face').lipGap - 6 / 300) < 1e-6);
});

test('timestamps: microseconds in, milliseconds out, counted from the given origin', () => {
  assert.equal(tsToMs(2_000_000), 2000);
  const n = createNormalizer({ origin: us(0) / 1000 });
  const ev = n.push(packet(1500));
  assert.equal(Math.round(ev.find((e) => e.kind === 'pulse').t), 1500);
});

test('overlapping packets do not produce duplicate samples', () => {
  const n = createNormalizer();
  const a = n.push(packet(0)).filter((e) => e.kind === 'breath').length;
  const b = n.push(packet(0)).filter((e) => e.kind === 'breath').length;
  assert.equal(a, 2); assert.equal(b, 0);
});

test('too few landmarks gives no face event instead of garbage', () => {
  assert.equal(faceFromLandmarks([{ x: 1, y: 1 }]), null);
  assert.equal(faceFromLandmarks(null), null);
});
