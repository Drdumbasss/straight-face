import test from 'node:test';
import assert from 'node:assert/strict';
import { voicedSeconds, trimToVoiced, cleanTranscript, normalizePeak, voiceFeatures, createSoundGate, MAX_LABEL } from '../src/core/voice.js';

const RATE = 16000;
/** `total` seconds of quiet noise with a 0.1-amplitude tone from `from` to `to` seconds. */
function clip(total, from, to, noise = 0) {
  const a = new Float32Array(total * RATE);
  for (let i = 0; i < a.length; i++) {
    const t = i / RATE;
    a[i] = noise * Math.sin(i * 12.9898) + (t >= from && t < to ? 0.1 * Math.sin(2 * Math.PI * 220 * t) : 0);
  }
  return a;
}

/** 6 s with a voice-like sound (a note plus five overtones) from 1 to 5 s. `glide` = semitones up and down around `hz`. */
function voice(hz, { amp = 0.1, glide = 0 } = {}) {
  const a = new Float32Array(6 * RATE);
  let phase = 0;
  for (let i = 0; i < a.length; i++) {
    const t = i / RATE;
    a[i] = 0.0005 * Math.sin(i * 12.9898);
    if (t < 1 || t >= 5) continue;
    phase += 2 * Math.PI * hz * 2 ** (glide * Math.sin(2 * Math.PI * t) / 12) / RATE;
    for (let k = 1; k <= 6; k++) a[i] += (amp / k) * Math.sin(k * phase);
  }
  return a;
}

test('pitch: pure tones and voice-like sounds are read within 3 Hz', () => {
  assert.ok(Math.abs(voiceFeatures(clip(4, 1, 3)).voicePitch - 220) < 3);
  for (const hz of [85, 120, 180, 300]) {
    const f = voiceFeatures(voice(hz));
    assert.ok(Math.abs(f.voicePitch - hz) < 3, `${hz} Hz read as ${f.voicePitch}`);
  }
});

test('pitch movement: a steady note scores near zero, a gliding one clearly higher', () => {
  const flat = voiceFeatures(voice(150)).voicePitchVar, some = voiceFeatures(voice(150, { glide: 1.5 })).voicePitchVar;
  const lots = voiceFeatures(voice(150, { glide: 4 })).voicePitchVar;
  assert.ok(flat < 0.2 && some > flat + 0.5 && lots > some + 1, `${flat} < ${some} < ${lots}`);
});

test('loudness: half the amplitude is 6 dB quieter, and the pitch does not change', () => {
  const loud = voiceFeatures(voice(140, { amp: 0.1 })), soft = voiceFeatures(voice(140, { amp: 0.05 }));
  assert.ok(Math.abs(loud.voiceLoud - soft.voiceLoud - 6.02) < 0.3, `${loud.voiceLoud} vs ${soft.voiceLoud}`);
  assert.ok(Math.abs(loud.voicePitch - soft.voicePitch) < 1);
});

test('no voice gives null for all three, never a made-up number', () => {
  const none = { voicePitch: null, voicePitchVar: null, voiceLoud: null };
  let seed = 1;
  const hiss = clip(4, 0, 0).map((_, i) => (i > RATE && i < 3 * RATE ? 0.2 * (((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5) : 0));
  assert.deepEqual(voiceFeatures(new Float32Array(3 * RATE)), none, 'silence');
  assert.deepEqual(voiceFeatures(new Float32Array(0)), none, 'empty clip');
  assert.deepEqual(voiceFeatures(clip(3, 1, 1.3)), none, 'only 0.3 s of sound');
  assert.deepEqual(voiceFeatures(hiss), none, 'loud hiss has no pitch');
});

test('sound from before the cue is not measured', () => {
  assert.equal(voiceFeatures(clip(3, 0, 0.6), { cueOffsetSec: 0.6 }).voicePitch, null);
});

test('normalizePeak: louder copy for Whisper, at most +30 dB, input untouched', () => {
  const peak = (a) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  const src = clip(2, 0.5, 1.5);
  assert.ok(Math.abs(peak(normalizePeak(src)) - 0.9) < 0.001);
  assert.ok(Math.abs(peak(src) - 0.1) < 0.001);
  assert.ok(Math.abs(peak(normalizePeak(src.map((v) => v / 1000))) - 0.0001 * 31.62) < 1e-5);
  assert.equal(peak(normalizePeak(new Float32Array(100))), 0);
});

test('sound gate: room noise and a muted microphone stay dark, a voice lights it', () => {
  const gate = createSoundGate();
  for (let i = 0; i < 30; i++) assert.equal(gate(0), false);
  for (let i = 0; i < 100; i++) assert.equal(gate(0.004 + 0.001 * Math.sin(i)), false);
  assert.equal(gate(0.05), true);
});

test('voice guard: silence, faint noise and an empty clip have no speech', () => {
  assert.equal(voicedSeconds(new Float32Array(RATE * 3)), 0);
  assert.equal(voicedSeconds(clip(3, 0, 0, 0.005)), 0);
  assert.equal(voicedSeconds(clip(3, 0, 0, 0.05)), 0, 'steady loud noise is not speech');
  assert.equal(voicedSeconds(new Float32Array(0)), 0);
});

test('voice guard: one second of tone counts as about one second', () => {
  assert.ok(Math.abs(voicedSeconds(clip(4, 1, 2)) - 1) < 0.1);
  assert.ok(Math.abs(voicedSeconds(clip(4, 1, 2, 0.005)) - 1) < 0.1);
});

test('trimToVoiced keeps the speech plus a small margin and never touches the input', () => {
  const src = clip(12, 2, 5, 0.004);
  const out = trimToVoiced(src);
  assert.ok(Math.abs(out.length / RATE - 3.8) < 0.1, `got ${out.length / RATE} s`); // 0.3 + 3 + 0.5
  assert.notEqual(out.buffer, src.buffer);
  assert.equal(out.byteLength, out.buffer.byteLength, 'the buffer sent to Whisper holds only the trimmed part');
  assert.equal(src.length, 12 * RATE);
  assert.ok(Math.abs(trimToVoiced(clip(3, 0, 3 - 0.5)).length / RATE - 3) < 0.05, 'margins stop at the clip edges');
  assert.equal(trimToVoiced(new Float32Array(RATE)).length, 0);
});

test('cleanTranscript drops what Whisper invents on silence', () => {
  for (const junk of ['', '   ', null, undefined, 'you', 'You.', ' Thank you.', 'Thanks for watching!', '[BLANK_AUDIO]', '(wind blowing)', '[MUSIC] [MUSIC]', '...']) {
    assert.equal(cleanTranscript(junk), '', JSON.stringify(junk));
  }
  assert.equal(cleanTranscript('I broke my arm. Thank you.'), 'I broke my arm.');
  assert.equal(cleanTranscript('I broke my arm. you'), 'I broke my arm.');
});

test('cleanTranscript keeps real sentences', () => {
  assert.equal(cleanTranscript(' I once  broke my arm. '), 'I once broke my arm.');
  assert.equal(cleanTranscript('I never said thank you.'), 'I never said thank you.');
  assert.equal(cleanTranscript('My mother loves you.'), 'My mother loves you.');
  const long = cleanTranscript('word '.repeat(80));
  assert.ok(long.length <= MAX_LABEL && long.endsWith('…'));
});
