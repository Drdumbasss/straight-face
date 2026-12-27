// Feature extraction on hand-made signals where the right answer is known.
import test from 'node:test';
import assert from 'node:assert/strict';
import { extractFeatures, breathScale } from '../src/core/features.js';

const WIN = { cue: 10000, speakEnd: 22000, end: 26000 };

/** 30 s of clean signals; options carve in the behaviours under test. */
function make({ holdFrom = null, holdMs = 0, blinksAt = [], talk = [[10700, 19000]], pulse = 70, lost = false } = {}) {
  const ev = [];
  let phase = 0;
  for (let t = 0; t < 30000; t += 40) {
    const holding = holdFrom != null && t >= holdFrom && t < holdFrom + holdMs;
    if (!holding) phase += (2 * Math.PI * 15 / 60) * 0.04;
    const flat = lost && t > 9000;
    ev.push({ kind: 'breath', t, chest: flat ? 0.01 : Math.sin(phase), abdomen: null });
    ev.push({ kind: 'blink', t, on: blinksAt.some((b) => t >= b && t < b + 160) });
    ev.push({ kind: 'talk', t, on: talk.some(([a, b]) => t >= a && t < b) });
    ev.push({ kind: 'face', t, lipGap: 0.01, lipHeight: 0.13, mouthWidth: 0.5, brow: 0.06, headX: 320 + 10 * Math.sin(t / 500), headY: 240, roll: 0, scale: 150 });
  }
  for (let t = 10000; t < 30000; t += 1000) ev.push({ kind: 'pulse', t, value: pulse, confidence: 80 });
  return ev;
}

test('a 2.5 s breath hold is measured as about 2.5 s', () => {
  const calm = extractFeatures(make(), WIN);
  const held = extractFeatures(make({ holdFrom: 11000, holdMs: 2500 }), WIN);
  assert.ok(calm.holdSec < 1.2, `calm hold ${calm.holdSec}`);
  assert.ok(held.holdSec > 2.2 && held.holdSec < 3.6, `held ${held.holdSec}`);
});

test('breathing rate is read from the waveform', () => {
  const f = extractFeatures(make(), WIN);
  assert.ok(Math.abs(f.breathRate - 15) < 3, `rate ${f.breathRate}`);
});

test('a lost breathing signal is reported as "no data", never as a giant breath hold', () => {
  const f = extractFeatures(make({ lost: true }), WIN);
  assert.equal(f.holdSec, null);
  assert.equal(f.breathRate, null);
});

test('blinks are counted while speaking and right after, separately', () => {
  const f = extractFeatures(make({ blinksAt: [11000, 14000, 17000, 20000, 22500, 23200, 24000, 25000] }), WIN);
  assert.equal(Math.round(f.blinkRate), 20);  // 4 blinks in 12 s
  assert.equal(Math.round(f.blinkAfter), 60); // 4 blinks in 4 s
  assert.ok(f.stareSec >= 2.9 && f.stareSec <= 3.2);
});

test('start delay, talking time and the longest pause', () => {
  const f = extractFeatures(make({ talk: [[11500, 15000], [16400, 19000]] }), WIN);
  assert.ok(Math.abs(f.startDelay - 1.5) < 0.1, `delay ${f.startDelay}`);
  assert.ok(Math.abs(f.talkTime - 6.1) < 0.2, `talk ${f.talkTime}`);
  assert.ok(Math.abs(f.pauseSec - 1.4) < 0.1, `pause ${f.pauseSec}`);
});

test('pulse is taken from the late part of the window', () => {
  assert.equal(Math.round(extractFeatures(make({ pulse: 77 }), WIN).pulse), 77);
});

test('missing signals give null, not zero', () => {
  const onlyBreath = make().filter((e) => e.kind === 'breath');
  const f = extractFeatures(onlyBreath, WIN);
  assert.equal(f.pulse, null); assert.equal(f.blinkRate, null); assert.equal(f.startDelay, null); assert.equal(f.headMove, null);
  assert.ok(f.holdSec != null);
});

test('breathScale needs real data', () => {
  assert.equal(breathScale([]), null);
  assert.ok(breathScale(make()) > 1.5);
});
