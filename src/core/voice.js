// src/core/voice.js — pure helpers for the microphone sound of one line (no DOM, no Electron).
// Two separate jobs:
//  - HOW it sounded: voiceFeatures() gives pitch, pitch movement and loudness. These feed the guess and the coaching.
//  - WHAT was said: trimming and clean-up around the speech-to-text step. The transcript is only a label.
// The voice numbers come from this file, not from the Presage SDK.
import { stats } from './features.js';

const FRAME_SEC = 0.03;    // 30 ms frames
const MIN_RMS = 0.003;     // quieter than this (-50 dB) is never speech. Low, because automatic gain is off (starting guess, not tuned on a real mic yet)
const FLOOR_FACTOR = 3;    // speech must be 3x louder than the quietest tenth of the clip
const PAD_BEFORE = 0.3, PAD_AFTER = 0.5; // seconds kept around the speech
export const MIN_VOICED_SEC = 0.4;       // less speech than this: do not ask Whisper, it invents words on silence
export const MAX_LABEL = 140;

/** One true/false per 30 ms frame: is it loud enough to be speech? */
function voicedFrames(f32, rate) {
  const size = Math.round(rate * FRAME_SEC), rms = [];
  for (let at = 0; at + size <= f32.length; at += size) {
    let sum = 0;
    for (let i = at; i < at + size; i++) sum += f32[i] * f32[i];
    rms.push(Math.sqrt(sum / size));
  }
  const floor = [...rms].sort((a, b) => a - b)[Math.floor(rms.length * 0.1)] ?? 0;
  const limit = Math.max(MIN_RMS, FLOOR_FACTOR * floor);
  return { size, voiced: rms.map((v) => v > limit) };
}

/**
 * Live check for the level meter: feed it one level (RMS) per tick, it says "that is sound, not room noise".
 * The floor follows the quietest recent level and creeps up slowly, so a fan that starts later becomes floor too.
 */
export function createSoundGate() {
  let floor = null;
  return (rms) => {
    if (!(rms > 0)) return false; // exact zero: microphone muted or still starting, tells us nothing about the room
    floor = floor == null ? rms : Math.min(rms, floor * 1.01);
    return rms > Math.max(MIN_RMS, FLOOR_FACTOR * floor);
  };
}

/** Seconds of the clip that are loud enough to be speech. */
export function voicedSeconds(f32, rate = 16000) {
  return voicedFrames(f32, rate).voiced.filter(Boolean).length * FRAME_SEC;
}

/** Cut the quiet before and after the speech, so Whisper does not have to listen to room noise. Always a copy. */
export function trimToVoiced(f32, rate = 16000) {
  const { size, voiced } = voicedFrames(f32, rate);
  const first = voiced.indexOf(true), last = voiced.lastIndexOf(true);
  if (first < 0) return new Float32Array(0);
  return f32.slice(Math.max(0, first * size - Math.round(PAD_BEFORE * rate)),
    Math.min(f32.length, (last + 1) * size + Math.round(PAD_AFTER * rate)));
}

const MAX_GAIN = 10 ** (30 / 20); // +30 dB
/** Louder copy for Whisper only (peak at 0.9). Never measure the voice on this one: it hides how loud the player was. */
export function normalizePeak(f32) {
  let peak = 0;
  for (let i = 0; i < f32.length; i++) peak = Math.max(peak, Math.abs(f32[i]));
  const gain = peak > 0 ? Math.min(MAX_GAIN, 0.9 / peak) : 1;
  return f32.map((v) => v * gain);
}

// ---- how the voice sounded ----
const PITCH_MIN = 70, PITCH_MAX = 350;  // Hz, covers ordinary speaking voices
const PITCH_FRAME_SEC = 0.04;
const PERIODIC = 0.15;                  // YIN threshold: above this the frame is noise, a breath or an "s", not a pitched voice
const MAX_JUMP = 10;                    // semitones from the median; further away is almost always an octave mistake
const NO_VOICE = { voicePitch: null, voicePitchVar: null, voiceLoud: null };

/**
 * Pitch of one short frame with the YIN method: slide the frame over itself and find the shortest shift at which it
 * repeats. `d` is scratch space. Returns Hz, or null when nothing repeats clearly enough.
 */
function framePitch(x, at, len, rate, d) {
  const lo = Math.floor(rate / PITCH_MAX), hi = Math.min(d.length - 1, Math.ceil(rate / PITCH_MIN));
  const width = len - hi;
  let total = 0;
  d[0] = 1;
  for (let lag = 1; lag <= hi; lag++) {
    let sum = 0;
    for (let i = at; i < at + width; i++) { const e = x[i] - x[i + lag]; sum += e * e; }
    total += sum;
    d[lag] = total > 0 ? sum * lag / total : 1; // 0 = perfect repeat, about 1 = no repeat
  }
  for (let lag = 1; lag < hi; lag++) {
    if (d[lag] >= PERIODIC || d[lag + 1] < d[lag]) continue; // walk down to the bottom of the first deep dip
    if (lag < lo) return null;                               // repeats faster than any speaking voice
    const a = d[lag - 1], b = d[lag], c = d[lag + 1], bend = a - 2 * b + c;
    return rate / (lag + (bend > 0 ? (a - c) / (2 * bend) : 0)); // parabola: finer than one sample
  }
  return null;
}

/**
 * How one line sounded.
 * @param {Float32Array} pcm  mono sound as recorded (NOT normalised)
 * @param {{cueOffsetSec?:number, rate?:number}} opts  cueOffsetSec = sound kept from before the "speak" cue; it is skipped
 * @returns {{voicePitch:number|null, voicePitchVar:number|null, voiceLoud:number|null}}
 *   Hz (median), semitones (spread), dB (0 = loudest the microphone can record). All null under 0.4 s of pitched voice.
 */
export function voiceFeatures(pcm, { cueOffsetSec = 0, rate = 16000 } = {}) {
  const line = pcm.subarray(Math.round(cueOffsetSec * rate));
  const { size, voiced } = voicedFrames(line, rate);
  if (voiced.filter(Boolean).length * FRAME_SEC < MIN_VOICED_SEC) return { ...NO_VOICE };
  // half the sample rate is plenty for pitch and makes the search about four times cheaper
  const half = new Float32Array(line.length >> 1);
  for (let i = 0; i < half.length; i++) half[i] = (line[2 * i] + line[2 * i + 1]) / 2;
  const hz = rate / 2, len = Math.round(hz * PITCH_FRAME_SEC), scratch = new Float32Array(Math.ceil(hz / PITCH_MIN) + 1);
  const pitches = [];
  let power = 0;
  voiced.forEach((on, k) => {
    if (!on) return;
    const at = Math.round(((k + 0.5) * size) / 2 - len / 2); // 40 ms window centred on the 30 ms frame
    if (at < 0 || at + len > half.length) return;
    const f = framePitch(half, at, len, hz, scratch);
    if (f == null) return;
    pitches.push(f);
    let sum = 0;
    for (let i = k * size; i < (k + 1) * size; i++) sum += line[i] * line[i];
    power += sum / size;
  });
  if (pitches.length * FRAME_SEC < MIN_VOICED_SEC) return { ...NO_VOICE }; // loud, but not a voice
  const mid = stats.median(pitches);
  const steps = pitches.map((f) => 12 * Math.log2(f / mid)).filter((s) => Math.abs(s) <= MAX_JUMP);
  return { voicePitch: mid, voicePitchVar: stats.sd(steps), voiceLoud: 10 * Math.log10(power / pitches.length) };
}

// ---- what was said ----
// What Whisper writes when it hears nothing.
const JUNK = 'thank you(?: very much| so much| for watching)?|thanks for watching|you';
const ONLY_JUNK = new RegExp(`^(?:${JUNK})[.!?]*$`, 'i');
const TRAILING_JUNK = new RegExp(`([.!?])(?:\\s+(?:${JUNK})[.!?]*)+$`, 'i');
const ONLY_BRACKETS = /^(?:\s*(?:\[[^\]]*\]|\([^)]*\))[\s.]*)+$/;

/** Whisper's raw text -> a short label, or '' when nothing usable was heard. */
export function cleanTranscript(text) {
  let s = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (ONLY_BRACKETS.test(s) || !/[\p{L}\p{N}]/u.test(s)) return '';
  s = s.replace(TRAILING_JUNK, '$1');
  if (ONLY_JUNK.test(s)) return '';
  return s.length > MAX_LABEL ? `${s.slice(0, MAX_LABEL - 1).trimEnd()}…` : s;
}
