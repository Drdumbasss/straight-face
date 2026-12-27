// src/core/features.js
// Turns the raw signal events recorded during ONE statement into a handful of plain numbers
// ("features"). No guessing happens here. Every number is something a viewer can picture:
// seconds of held breath, blinks per minute, seconds before the first word, and so on.
//
// A statement window is { cue, speakEnd, end } in source-clock milliseconds:
//   cue      = the moment the player is told "speak"
//   speakEnd = end of the speaking time
//   end      = end of the quiet "hold the look" time after the statement

const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const sd = (a) => {
  if (a.length < 2) return 0;
  const m = mean(a);
  return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1));
};
const median = (a) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const h = s.length >> 1;
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
};
const pct = (a, p) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))];
};
export const stats = { mean, sd, median, pct };

const between = (events, kind, a, b) => events.filter((e) => e.kind === kind && e.t >= a && e.t < b);

function smooth(samples, key, halfMs) {
  // centred moving average over time (samples are {t, [key]})
  const out = [];
  let lo = 0, hi = 0, sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const t = samples[i].t;
    while (hi < samples.length && samples[hi].t <= t + halfMs) { sum += samples[hi][key]; hi++; }
    while (samples[lo].t < t - halfMs) { sum -= samples[lo][key]; lo++; }
    out.push({ t, v: sum / (hi - lo) });
  }
  return out;
}

/** Breathing waveform as one clean series: chest if present, otherwise abdomen. */
export function breathSeries(events, a, b) {
  const raw = between(events, 'breath', a, b)
    .map((e) => ({ t: e.t, x: e.chest ?? e.abdomen }))
    .filter((e) => Number.isFinite(e.x));
  return raw.length ? smooth(raw, 'x', 200) : [];
}

/** Typical swing of the player's breathing over the whole session (5th to 95th percentile). */
export function breathScale(events) {
  const s = breathSeries(events, -Infinity, Infinity).map((p) => p.v);
  if (s.length < 30) return null;
  const range = pct(s, 0.95) - pct(s, 0.05);
  return range > 0 ? range : null;
}

/** Longest stretch where the breathing line stays almost flat (inside 12% of the usual swing). */
function longestHold(series, scale) {
  if (series.length < 5 || !scale) return null;
  const band = 0.12 * scale;
  let best = 0;
  let lo = 0;
  // two-pointer window with running min/max recomputed lazily (series is short: a few hundred points)
  for (let hi = 0; hi < series.length; hi++) {
    for (;;) {
      let mn = Infinity, mx = -Infinity;
      for (let k = lo; k <= hi; k++) { const v = series[k].v; if (v < mn) mn = v; if (v > mx) mx = v; }
      if (mx - mn <= band || lo === hi) break;
      lo++;
    }
    best = Math.max(best, series[hi].t - series[lo].t);
  }
  return best / 1000;
}

/** Breaths per minute from upward crossings of the middle line, with a dead-band against jitter. */
function breathsPerMinute(series, scale) {
  if (series.length < 10 || !scale) return null;
  const mid = mean(series.map((p) => p.v));
  const band = 0.1 * scale;
  let state = series[0].v > mid ? 1 : -1;
  let ups = 0;
  for (const p of series) {
    if (state < 0 && p.v > mid + band) { state = 1; ups++; } else if (state > 0 && p.v < mid - band) state = -1;
  }
  const minutes = (series.at(-1).t - series[0].t) / 60000;
  return minutes > 0 ? ups / minutes : null;
}

/** Rising edges of an on/off signal, as onset times. */
function onsets(evts) {
  const out = [];
  let prev = false;
  for (const e of evts) { if (e.on && !prev) out.push(e.t); prev = e.on; }
  return out;
}

/** On/off signal as [start, end] runs, dropping blips shorter than minMs and bridging gaps shorter than bridgeMs. */
function runs(evts, endT, minMs, bridgeMs) {
  const raw = [];
  let start = null;
  for (const e of evts) {
    if (e.on && start == null) start = e.t;
    else if (!e.on && start != null) { raw.push([start, e.t]); start = null; }
  }
  if (start != null) raw.push([start, endT]);
  const merged = [];
  for (const r of raw) {
    if (merged.length && r[0] - merged.at(-1)[1] < bridgeMs) merged.at(-1)[1] = r[1];
    else merged.push([...r]);
  }
  return merged.filter((r) => r[1] - r[0] >= minMs);
}

/**
 * @param {Array<object>} events  all recorded events (any order per kind is fine, t ascending per kind)
 * @param {{cue:number, speakEnd:number, end:number}} win
 * @param {{breathScale:number|null}} ctx  session-wide context
 * @returns {Record<string, number|null>} features; null = this signal was not available
 */
export function extractFeatures(events, win, ctx = {}) {
  const { cue, speakEnd, end } = win;
  const f = {};
  const scale = ctx.breathScale ?? breathScale(events);

  // ---- breathing ----
  const bSpeak = breathSeries(events, cue - 1000, speakEnd);
  const bAfter = breathSeries(events, speakEnd, end);
  f.holdSec = longestHold(bSpeak, scale);
  f.breathRate = breathsPerMinute(bSpeak, scale);
  f.breathDepth = bSpeak.length >= 10 && scale
    ? (pct(bSpeak.map((p) => p.v), 0.95) - pct(bSpeak.map((p) => p.v), 0.05)) / scale : null;
  f.afterSigh = bAfter.length >= 10 && scale
    ? (Math.max(...bAfter.map((p) => p.v)) - Math.min(...bAfter.map((p) => p.v))) / scale : null;

  // A flat breathing line for most of a statement is a lost signal (moved out of frame, bad light),
  // not a heroic breath hold. Do not turn a dropout into a tell.
  if (f.holdSec != null && (f.holdSec > 6 || (f.breathDepth != null && f.breathDepth < 0.2))) {
    f.holdSec = null; f.breathRate = null; f.breathDepth = null; f.afterSigh = null;
  }

  // ---- pulse (SDK value is a ~12 s average, so read it late in the window) ----
  let pulses = between(events, 'pulse', cue + 5000, end + 1).filter((e) => (e.confidence ?? 100) > 0);
  if (!pulses.length) pulses = between(events, 'pulse', cue, end + 1).slice(-1);
  f.pulse = pulses.length ? mean(pulses.map((e) => e.value)) : null;

  // ---- eyes ----
  const blinkAll = between(events, 'blink', cue, end);
  if (blinkAll.length >= 5) {
    const on = onsets(blinkAll);
    const speakOn = on.filter((t) => t < speakEnd);
    const afterOn = on.filter((t) => t >= speakEnd);
    f.blinkRate = speakOn.length / ((speakEnd - cue) / 60000);
    f.blinkAfter = afterOn.length / ((end - speakEnd) / 60000);
    const marks = [cue, ...on, end];
    let gap = 0;
    for (let i = 1; i < marks.length; i++) gap = Math.max(gap, marks[i] - marks[i - 1]);
    f.stareSec = gap / 1000;
  } else { f.blinkRate = null; f.blinkAfter = null; f.stareSec = null; }

  // ---- voice (talking yes/no only; the SDK does not hear words) ----
  const talkAll = between(events, 'talk', cue, end);
  if (talkAll.length >= 5) {
    const r = runs(talkAll, end, 250, 250);
    if (r.length) {
      f.startDelay = (r[0][0] - cue) / 1000;
      f.talkTime = r.reduce((s, x) => s + (x[1] - x[0]), 0) / 1000;
      let pause = 0;
      for (let i = 1; i < r.length; i++) pause = Math.max(pause, r[i][0] - r[i - 1][1]);
      f.pauseSec = pause / 1000;
    } else { f.startDelay = (end - cue) / 1000; f.talkTime = 0; f.pauseSec = 0; }
  } else { f.startDelay = null; f.talkTime = null; f.pauseSec = null; }

  // ---- head and face shape (from landmarks) ----
  const faceSpeak = between(events, 'face', cue, speakEnd);
  const faceAfter = between(events, 'face', speakEnd, end);
  if (faceSpeak.length >= 10) {
    let travel = 0;
    for (let i = 1; i < faceSpeak.length; i++) {
      const a = faceSpeak[i - 1], b = faceSpeak[i];
      const s = (a.scale + b.scale) / 2 || 1;
      travel += Math.hypot(b.headX - a.headX, b.headY - a.headY) / s;
    }
    // head travel per second, in "eye-widths" x100 so the numbers are readable
    f.headMove = (travel / ((faceSpeak.at(-1).t - faceSpeak[0].t) / 1000)) * 100;
    const brow = faceSpeak.map((e) => e.brow).filter(Number.isFinite);
    f.browMove = brow.length >= 10 ? sd(brow) * 1000 : null;
    f.smileSpeak = mean(faceSpeak.map((e) => e.mouthWidth));
  } else { f.headMove = null; f.browMove = null; f.smileSpeak = null; }
  if (faceAfter.length >= 5) {
    const widthAfter = mean(faceAfter.map((e) => e.mouthWidth));
    // how much the mouth corners pulled in right after the last word (x100). Positive = smile dropped.
    f.smileDrop = f.smileSpeak != null ? (f.smileSpeak - widthAfter) * 100 : null;
    f.lipHeight = mean(faceAfter.map((e) => e.lipHeight)) * 100; // smaller = lips pressed together
  } else { f.smileDrop = null; f.lipHeight = null; }
  delete f.smileSpeak;

  // ---- expression scores (arrive only every few seconds on the real SDK) ----
  const ex = between(events, 'expr', cue, end);
  if (ex.length >= 1) {
    f.neutral = mean(ex.map((e) => e.scores.neutral));
    f.tense = Math.max(...ex.map((e) => Math.max(e.scores.fear, e.scores.contempt, e.scores.disgust)));
  } else { f.neutral = null; f.tense = null; }

  return f;
}
