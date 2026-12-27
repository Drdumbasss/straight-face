// src/renderer/voice.js — the microphone. Records one line at a time in memory and hands back 16 kHz sound.
// Separate from the SDK's camera stream, which stays video only. Nothing is saved or uploaded.
import { openPreferReal } from '../signals/smartspectra.js';
import { createSoundGate } from '../core/voice.js';
export const KEEP_BEFORE_CUE = 300; // ms kept before the "speak" cue, so the first word is not clipped
let stream = null, opening = 0, meter = null;

export async function open() {
  close();
  const mine = opening;
  // Prefer a real microphone (the webcam's) over a phone-as-webcam audio driver that may be silent.
  // Automatic gain must stay OFF: it evens out the volume, and loudness is one of the things we measure.
  const s = await openPreferReal('audioinput', {
    audio: { channelCount: 1, echoCancellation: false, noiseSuppression: true, autoGainControl: false }, video: false });
  if (mine !== opening) { s.getTracks().forEach((t) => t.stop()); throw new Error('cancelled'); }
  stream = s;
  try { // level meter for the screen only; a round works without it
    const ctx = new AudioContext(), node = ctx.createAnalyser();
    node.fftSize = 2048; // about 45 ms of sound
    ctx.createMediaStreamSource(s).connect(node); // not connected to the speakers
    ctx.resume().catch(() => {});
    meter = { ctx, node, buf: new Float32Array(node.fftSize), isSound: createSoundGate() };
  } catch { meter = null; }
}
/** Microphone level right now: { rms, sound } (sound = clearly above the room noise), or null when there is no meter. */
export function level() {
  if (!meter) return null;
  meter.node.getFloatTimeDomainData(meter.buf);
  let sum = 0;
  for (const v of meter.buf) sum += v * v;
  const rms = Math.sqrt(sum / meter.buf.length);
  return { rms, sound: meter.isSound(rms) };
}
/** Microphone off. */
export function close() {
  opening++;
  meter?.ctx.close().catch(() => {}); meter = null;
  for (const t of stream?.getTracks() || []) t.stop();
  stream = null;
}

/** Start recording a line. Call cue() when the player should speak, stop() when time is up, discard() to throw it away. */
export function startClip() {
  const rec = new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 64000 });
  let chunks = [], t0 = performance.now(), tCue = t0;
  rec.onstart = () => { t0 = performance.now(); };
  rec.ondataavailable = (e) => { chunks.push(e.data); };
  const done = new Promise((r) => { rec.onstop = r; });
  const stop = () => { if (rec.state !== 'inactive') rec.stop(); };
  rec.start();
  return {
    cue() { tCue = performance.now(); },
    stop,
    discard() { stop(); done.then(() => { chunks = []; }); },
    /** Decode to 16 kHz mono, from just before the cue. Call after stop(), outside the measured window. */
    async pcm() {
      await done;
      const data = await new Blob(chunks).arrayBuffer();
      chunks = [];
      const audio = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(data); // resamples to 16 kHz
      const skip = Math.max(0, tCue - t0 - KEEP_BEFORE_CUE);
      return audio.getChannelData(0).slice(Math.round(skip * 16));
    },
  };
}

/** Plain words for a microphone that would not open. */
export function micProblem(e) {
  if (e?.name === 'NotAllowedError') return 'Windows is blocking the microphone: Settings > Privacy > Microphone > allow desktop apps. Your cards will show line numbers instead of your words.';
  if (e?.name === 'NotFoundError') return 'No microphone found. Your cards will show line numbers instead of your words.';
  return 'The microphone could not be opened. Your cards will show line numbers instead of your words.';
}
