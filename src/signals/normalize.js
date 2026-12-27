// src/signals/normalize.js
// Turns a decoded SmartSpectra `Metrics` packet into the small, flat events the game uses.
// Both the real adapter and the recorded-video check go through this one function, and the
// simulator emits the very same event shapes, so the game never knows which source it has.
//
// Event shapes (t = milliseconds on the source's own clock):
//   { kind:'breath',     t, chest, abdomen }        breathing waveform sample (unitless)
//   { kind:'breathRate', t, value, confidence }      breaths per minute (SDK: ~30 s average)
//   { kind:'pulse',      t, value, confidence }      beats per minute (SDK: ~12 s average)
//   { kind:'pulseTrace', t, value }                  pulse waveform sample (relative, unitless)
//   { kind:'hrv',        t, rmssd, sdnn, confidence }  needs ~60 s
//   { kind:'blink',      t, on }                     blink detected yes/no
//   { kind:'talk',       t, on }                     talking detected yes/no
//   { kind:'expr',       t, scores:{happy,neutral,sad,angry,fear,surprise,disgust,contempt} } 0..100
//   { kind:'face',       t, lipGap, mouthWidth, headX, headY, roll, scale }  from the 478 landmarks

const EXPRESSION_NAMES = {
  1: 'angry', 2: 'contempt', 3: 'disgust', 4: 'fear', 5: 'happy', 6: 'neutral', 7: 'sad', 8: 'surprise',
  ANGRY: 'angry', CONTEMPT: 'contempt', DISGUST: 'disgust', FEAR: 'fear', HAPPY: 'happy',
  NEUTRAL: 'neutral', SAD: 'sad', SURPRISE: 'surprise',
};

export function tsToMs(ts) {
  if (ts == null) return null;
  let us;
  if (typeof ts === 'number') us = ts;
  else if (typeof ts === 'bigint') us = Number(ts);
  else if (typeof ts.toNumber === 'function') us = ts.toNumber();
  else us = Number(ts);
  return us / 1000; // SDK timestamps are microseconds
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// MediaPipe-style 478-point face mesh indices.
const LM = { lipUpIn: 13, lipLowIn: 14, lipUpOut: 0, lipLowOut: 17, mouthL: 61, mouthR: 291,
  eyeL: 33, eyeR: 263, nose: 1, forehead: 10, chin: 152 };

/** Reduce 478 landmarks to a few numbers, all scaled by face size so distance to camera cancels out. */
export function faceFromLandmarks(pts) {
  if (!pts || pts.length < 300) return null;
  const p = (i) => pts[i];
  const eyeSpan = dist(p(LM.eyeL), p(LM.eyeR));
  const faceH = dist(p(LM.forehead), p(LM.chin));
  if (!(eyeSpan > 0) || !(faceH > 0)) return null;
  return {
    lipGap: dist(p(LM.lipUpIn), p(LM.lipLowIn)) / faceH,       // inner lips apart (mouth open)
    lipHeight: dist(p(LM.lipUpOut), p(LM.lipLowOut)) / faceH,  // visible lip height (shrinks when lips are pressed)
    mouthWidth: dist(p(LM.mouthL), p(LM.mouthR)) / eyeSpan,
    brow: (dist(p(105), p(159)) + dist(p(334), p(386))) / 2 / faceH, // eyebrow height above the eye
    headX: p(LM.nose).x, headY: p(LM.nose).y,                  // raw position (pixels or 0..1)
    roll: Math.atan2(p(LM.eyeR).y - p(LM.eyeL).y, p(LM.eyeR).x - p(LM.eyeL).x) * 180 / Math.PI,
    scale: eyeSpan,
  };
}

/**
 * @param {{origin?: number}} opts  origin = epoch milliseconds to count from. Live camera frames are
 *   stamped with wall-clock time, so the live adapter passes its own start time and can then map
 *   "now" exactly. Without it (recorded files) time starts at the first sample.
 */
export function createNormalizer({ origin = null } = {}) {
  let t0 = origin;
  const rel = (ts) => {
    const ms = tsToMs(ts);
    if (ms == null) return null;
    if (t0 == null) t0 = ms;
    return ms - t0;
  };
  // Trace packets can overlap (a "windowed slice"); only pass samples newer than the last one seen.
  const lastT = {};
  const fresh = (kind, t) => {
    if (t == null) return false;
    if (lastT[kind] != null && t <= lastT[kind]) return false;
    lastT[kind] = t; return true;
  };

  return {
    /** @returns {Array<object>} events in time order per kind */
    push(m) {
      const out = [];
      if (!m) return out;
      const b = m.breathing, c = m.cardio, f = m.face;

      if (b) {
        const lower = b.lowerTrace || [];
        const lowerByT = new Map(lower.map((s) => [String(s.timestamp), s.value]));
        for (const s of b.upperTrace || []) {
          const t = rel(s.timestamp);
          if (fresh('breath', t)) out.push({ kind: 'breath', t, chest: s.value, abdomen: lowerByT.get(String(s.timestamp)) ?? null });
        }
        if (!(b.upperTrace || []).length) {
          for (const s of lower) {
            const t = rel(s.timestamp);
            if (fresh('breath', t)) out.push({ kind: 'breath', t, chest: null, abdomen: s.value });
          }
        }
        for (const s of b.rate || []) {
          const t = rel(s.timestamp);
          if (fresh('breathRate', t)) out.push({ kind: 'breathRate', t, value: s.value, confidence: s.confidence ?? 0, stable: !!s.stable });
        }
      }
      if (c) {
        for (const s of c.pulseRate || []) {
          const t = rel(s.timestamp);
          if (fresh('pulse', t)) out.push({ kind: 'pulse', t, value: s.value, confidence: s.confidence ?? 0, stable: !!s.stable });
        }
        for (const s of c.arterialPressureTrace || []) {
          const t = rel(s.timestamp);
          if (fresh('pulseTrace', t)) out.push({ kind: 'pulseTrace', t, value: s.value });
        }
        for (const s of c.hrv || []) {
          const t = rel(s.timestamp);
          if (fresh('hrv', t)) out.push({ kind: 'hrv', t, rmssd: s.rmssd, sdnn: s.sdnn, confidence: s.confidence ?? 0, stable: !!s.stable });
        }
      }
      if (f) {
        for (const s of f.blinking || []) {
          const t = rel(s.timestamp);
          if (fresh('blink', t)) out.push({ kind: 'blink', t, on: !!s.detected });
        }
        for (const s of f.talking || []) {
          const t = rel(s.timestamp);
          if (fresh('talk', t)) out.push({ kind: 'talk', t, on: !!s.detected });
        }
        for (const s of f.expression || []) {
          const t = rel(s.timestamp);
          if (!fresh('expr', t)) continue;
          const scores = { happy: 0, neutral: 0, sad: 0, angry: 0, fear: 0, surprise: 0, disgust: 0, contempt: 0 };
          for (const sc of s.scores || []) {
            const name = EXPRESSION_NAMES[sc.type];
            if (name) scores[name] = sc.confidence ?? 0;
          }
          out.push({ kind: 'expr', t, scores });
        }
        for (const s of f.landmarks || []) {
          const t = rel(s.timestamp);
          if (!fresh('face', t)) continue;
          const face = faceFromLandmarks(s.value);
          if (face) out.push({ kind: 'face', t, ...face });
        }
      }
      return out;
    },
  };
}
