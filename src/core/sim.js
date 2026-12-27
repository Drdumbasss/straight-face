// src/core/sim.js
// DEMO MODE signal generator. It invents a "performer" and produces pulse, breathing, blink,
// talking and face streams shaped like the ones the real SDK sends (same event shapes, similar
// update rates, including the slow 12-second pulse average). It exists so the whole game can
// be built, tested and tried without a camera. It is NOT a reading of any real person, and the
// app labels it as a demo everywhere.
//
// The simulated performer is deliberately imperfect: truths are noisy, the first statement is
// more nervous than the rest (camera nerves), and each performer shows only some tells, some
// of them weak. So the guess can be wrong here too, like it will be with real people.

export function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.range = (lo, hi) => lo + (hi - lo) * next();
  next.normal = (m = 0, s = 1) => {
    const u = Math.max(1e-9, next()), v = next();
    return m + s * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  next.pick = (arr) => arr[Math.floor(next() * arr.length)];
  return next;
}

export const TELL_KEYS = ['hold', 'sigh', 'pulse', 'blink', 'slowStart', 'short', 'pause', 'freeze', 'lips', 'smile'];

/** A performer: resting levels plus which tells they leak when lying, and how strongly (0..1). */
export function makePersona(r, skill = 'normal') {
  const count = skill === 'pro' ? r.pick([0, 1, 1]) : skill === 'obvious' ? r.pick([4, 5]) : r.pick([2, 3, 3, 4]);
  const pool = [...TELL_KEYS];
  const tells = {};
  for (let i = 0; i < count; i++) {
    const k = pool.splice(Math.floor(r() * pool.length), 1)[0];
    tells[k] = skill === 'pro' ? r.range(0.2, 0.45) : skill === 'obvious' ? r.range(0.8, 1) : r.range(0.35, 1);
  }
  return {
    skill, tells,
    breathPerMin: r.range(12, 17), breathDepth: r.range(0.8, 1.2),
    heart: r.range(62, 82), blinkPerMin: r.range(13, 24),
    startDelay: r.range(0.5, 0.9), talkSec: r.range(7.5, 10), liveliness: r.range(0.7, 1.3),
    nerves: r.range(0.2, 1), // extra tension on the first statement, lie or not
  };
}

/**
 * The performer's voice: resting levels plus how the lie shifts them. Uses its own random stream, so adding it did not
 * change any other simulated signal. Numbers are invented, like the rest of this file.
 */
export function makeVoice(r, skill = 'normal') {
  const v = { pitch: r() < 0.5 ? r.range(95, 135) : r.range(170, 225), move: r.range(1.8, 3.2), loud: r.range(-34, -24), nerves: r.range(0, 1), shift: { pitch: 0, move: 0, loud: 0 } };
  const size = () => (skill === 'pro' ? r.range(0.05, 0.25) : skill === 'obvious' ? r.range(0.7, 1) : r.range(0.35, 0.9));
  const pool = ['pitch', 'move', 'loud'];
  const count = skill === 'obvious' ? r.pick([1, 2]) : r.pick([0, 1, 1]);
  for (let i = 0; i < count; i++) {
    const k = pool.splice(Math.floor(r() * pool.length), 1)[0];
    // under pressure: mostly higher, mostly flatter, louder or quieter
    v.shift[k] = size() * (k === 'pitch' ? r.pick([1, 1, 1, -1]) : k === 'move' ? r.pick([-1, -1, -1, 1]) : r.pick([1, -1]));
  }
  return v;
}
/** Voice features of one take, same keys as core/voice.js. `amount` scales the shift: 0 = truth, 1 = full lie. */
function takeVoice(r, v, amount, first) {
  return {
    voicePitch: v.pitch * (1 + 0.13 * v.shift.pitch * amount + (first ? 0.02 * v.nerves : 0) + r.normal(0, 0.025)),
    voicePitchVar: Math.max(0.4, v.move + 1.3 * v.shift.move * amount + r.normal(0, 0.3)),
    voiceLoud: v.loud + 5 * v.shift.loud * amount + r.normal(0, 1),
  };
}

const HZ = 30;
const DT = 1000 / HZ;

/**
 * Stepper. Call cue() when the stage changes, advance(t) to get the events up to time t (ms).
 * cue types: 'idle' | 'speak' (with { isLie, first, relief }) — the after-window follows a speak cue automatically.
 */
export function createSim({ seed = 1, skill = 'normal', persona = null, plan } = {}) {
  const r = rng(seed);
  const p = persona || makePersona(r, skill);
  const rv = rng(seed ^ 0x2545f491), voice = makeVoice(rv, skill); // separate stream, see makeVoice
  const speakMs = plan?.speakMs ?? 12000;
  const afterMs = plan?.afterMs ?? 4000;

  let t = 0;                 // sim clock, ms
  let phase = 0;             // breathing phase
  let breathAmp = p.breathDepth;
  let holdUntil = -1;
  let sighAt = -1;
  let heart = p.heart;       // latent heart rate
  const heartHist = [];      // for the 12 s average
  let beatPhase = 0;
  let nextPulseEmit = 10000;
  let nextExprEmit = 6000;
  let blinkUntil = -1;
  let headX = 0.5, headY = 0.45, vx = 0, vy = 0;
  let nodUntil = -1, nodStart = 0;
  let browUntil = -1;
  let smile = 0.15;
  let frame = 0;
  let take = null;           // current statement script
  const out = [];

  function scriptTake(c) {
    const lie = !!c.isLie;
    const k = (name) => (lie ? (p.tells[name] || 0) * (c.relief?.[name] ?? 1) : 0);
    const tense = (c.first ? p.nerves : 0) * 0.5; // camera nerves on statement one
    const start = Math.max(0.25, r.normal(p.startDelay, 0.25) + k('slowStart') * r.range(0.8, 1.3) + tense * 0.2);
    let talk = Math.max(3.5, r.normal(p.talkSec, 1.1) * (1 - 0.3 * k('short')));
    talk = Math.min(talk, speakMs / 1000 - start - 0.3);
    const pauses = [];
    const nPauses = r.pick([0, 1, 1, 2]);
    for (let i = 0; i < nPauses; i++) pauses.push({ at: r.range(0.25, 0.8) * talk, len: r.range(0.3, 0.55) });
    if (k('pause') > 0) pauses.push({ at: r.range(0.35, 0.6) * talk, len: 0.6 + k('pause') * r.range(0.9, 1.4) });
    const nods = [];
    const nNods = Math.round(r.range(2, 4.5) * p.liveliness * (1 - 0.85 * k('freeze')));
    for (let i = 0; i < nNods; i++) nods.push(start + r.range(0.1, 0.95) * talk);
    const brows = [];
    const nBrows = Math.round(r.range(1, 3.5) * p.liveliness * (1 - 0.7 * k('freeze')));
    for (let i = 0; i < nBrows; i++) brows.push(start + r.range(0.1, 0.95) * talk);
    return {
      lie, t0: t, start, talk, pauses, nods, brows,
      holdAt: k('hold') > 0 ? start - 0.6 : null, holdLen: 0.9 + k('hold') * r.range(1.4, 2.2),
      smallHoldAt: r() < 0.8 ? r.range(1, 8) : null, smallHoldLen: r.range(0.4, 1.5), // everyone pauses their breath a little while talking
      sigh: k('sigh') > 0 ? 1.5 + k('sigh') * r.range(0.9, 1.5) : (r() < 0.25 ? r.range(1.3, 1.7) : 0),
      heartUp: k('pulse') * r.range(7, 12) + tense * r.range(3, 7) + r.normal(0, 2.2), // truths wander by a few beats too
      blinkMul: (1 - 0.65 * k('blink') + tense * 0.3) * r.range(0.7, 1.3), blinkAfterMul: (1 + 2.6 * k('blink')) * r.range(0.6, 1.5),
      moveMul: (1 - 0.7 * k('freeze')) * (1 + tense * 0.4) * r.range(0.75, 1.3),
      lipPress: Math.max(k('lips'), r.range(0, 0.22)), smileDrop: Math.max(k('smile'), r.range(0, 0.2)),
      smileLevel: r.range(0.1, 0.3) * p.liveliness, fearFlash: lie && r() < 0.35 ? r.range(25, 55) : 0,
      depthMul: (1 - 0.25 * k('hold') - tense * 0.1) * r.range(0.88, 1.1),
    };
  }

  function step() {
    const sec = take ? (t - take.t0) / 1000 : -1;
    const inSpeak = take && sec < speakMs / 1000;
    const inAfter = take && !inSpeak && sec < (speakMs + afterMs) / 1000;
    if (take && !inSpeak && !inAfter) take = null;

    // ----- talking -----
    let talking = false;
    if (take && inSpeak && sec >= take.start && sec < take.start + take.talk) {
      const rel = sec - take.start;
      talking = !take.pauses.some((q) => rel >= q.at && rel < q.at + q.len);
    }

    // ----- breathing -----
    if (take) {
      if (take.holdAt != null && sec >= take.holdAt && holdUntil < t && sec < take.holdAt + 0.05) holdUntil = t + take.holdLen * 1000;
      if (take.smallHoldAt != null && Math.abs(sec - take.smallHoldAt) < 0.02) holdUntil = Math.max(holdUntil, t + take.smallHoldLen * 1000);
      if (inAfter && take.sigh && sighAt < take.t0) sighAt = t + 300;
    }
    const holding = t < holdUntil;
    const rate = p.breathPerMin * (talking ? 1.15 : 1);
    if (!holding) phase += (2 * Math.PI * rate / 60) * (DT / 1000) * (1 + 0.15 * Math.sin(t / 2300));
    const targetAmp = p.breathDepth * (take && inSpeak ? take.depthMul : 1) * (talking ? 0.85 : 1);
    breathAmp += (targetAmp - breathAmp) * 0.03;
    let sighBoost = 0;
    if (sighAt > 0 && t >= sighAt && t < sighAt + 2600) {
      const x = (t - sighAt) / 2600;
      sighBoost = (take ? take.sigh - 1 : 0.5) * p.breathDepth * Math.sin(Math.PI * x);
    }
    const chest = Math.sin(phase) * breathAmp + sighBoost + r.normal(0, 0.025);
    const abdomen = Math.sin(phase - 0.3) * breathAmp * 0.8 + sighBoost * 0.7 + r.normal(0, 0.025);

    // ----- heart -----
    const target = p.heart + (talking ? 2.5 : 0) + (take && (inSpeak || inAfter) ? take.heartUp * Math.min(1, sec / 4) : 0);
    heart += (target - heart) * 0.012 + r.normal(0, 0.05);
    heartHist.push(heart);
    if (heartHist.length > 12 * HZ) heartHist.shift();
    beatPhase += (2 * Math.PI * heart / 60) * (DT / 1000);
    const beat = Math.sin(beatPhase) + 0.35 * Math.sin(2 * beatPhase + 0.6) + r.normal(0, 0.04);

    // ----- blinking -----
    let blinkRate = p.blinkPerMin;
    if (take && inSpeak) blinkRate *= take.blinkMul;
    if (take && inAfter) blinkRate *= take.blinkAfterMul;
    if (t >= blinkUntil + 250 && r() < (blinkRate / 60) * (DT / 1000)) blinkUntil = t + r.range(120, 220);
    const blinking = t < blinkUntil;

    // ----- head, brows, mouth -----
    const move = (take && inSpeak ? take.moveMul : 0.8) * p.liveliness * (talking ? 1 : 0.5);
    vx += r.normal(0, 0.0014) * move - (headX - 0.5) * 0.004 - vx * 0.08;
    vy += r.normal(0, 0.001) * move - (headY - 0.45) * 0.004 - vy * 0.08;
    headX += vx; headY += vy;
    if (take && take.nods.length && sec >= take.nods[0]) { take.nods.shift(); nodUntil = t + 450; nodStart = t; }
    const nod = t < nodUntil ? 0.012 * Math.sin(Math.PI * (t - nodStart) / 450) : 0;
    if (take && take.brows.length && sec >= take.brows[0]) { take.brows.shift(); browUntil = t + 500; }
    const brow = 0.062 + (t < browUntil ? 0.012 : 0) + r.normal(0, 0.0008);
    let smileTarget = 0.1;
    if (take && inSpeak) smileTarget = take.smileLevel + 0.1;
    if (take && inAfter) smileTarget = (take.smileLevel + 0.1) * (1 - 0.9 * take.smileDrop) * 0.9;
    smile += (smileTarget - smile) * (take && inAfter && take.smileDrop > 0 ? 0.25 : 0.04);
    const mouthWidth = 0.5 + 0.22 * smile + (talking ? 0.015 * Math.sin(t / 90) : 0) + r.normal(0, 0.003);
    const lipGap = talking ? 0.02 + 0.02 * Math.abs(Math.sin(t / 70)) : 0.004 + Math.abs(r.normal(0, 0.001));
    const pressed = take && inAfter ? take.lipPress : 0;
    const lipHeight = 0.13 - 0.035 * pressed + (talking ? 0.012 * Math.abs(Math.sin(t / 70)) : 0) + r.normal(0, 0.002);

    // ----- emit, at rates close to what the real SDK was measured to send -----
    out.push({ kind: 'pulseTrace', t, value: beat });
    if (frame % 6 !== 5) out.push({ kind: 'breath', t, chest, abdomen });            // ~25/s
    if (frame % 8 !== 7) out.push({ kind: 'face', t, lipGap, lipHeight, mouthWidth, brow, headX: headX * 640, headY: (headY + nod) * 480, roll: r.normal(0, 0.4), scale: 150 }); // ~26/s
    if (frame % 5 < 3) { out.push({ kind: 'blink', t, on: blinking }); out.push({ kind: 'talk', t, on: talking }); } // ~18/s
    if (t >= nextPulseEmit) {
      nextPulseEmit = t + 1000;
      const avg = heartHist.reduce((s, x) => s + x, 0) / heartHist.length;
      out.push({ kind: 'pulse', t, value: avg + r.normal(0, 0.4), confidence: 80, stable: true });
    }
    if (t >= nextExprEmit) {
      nextExprEmit = t + 43; // the real SDK sends expression scores ~23 times a second
      const happy = Math.max(0, Math.min(90, smile * 140 + r.normal(0, 4)));
      const fear = take && take.fearFlash && inSpeak && sec > take.start && sec < take.start + 2.5 ? take.fearFlash : Math.abs(r.normal(2, 2));
      const rest = Math.max(0, 100 - happy - fear);
      out.push({ kind: 'expr', t, scores: { happy, fear, neutral: rest * 0.8, sad: rest * 0.08, surprise: rest * 0.06, angry: rest * 0.02, disgust: rest * 0.02, contempt: rest * 0.02 } });
    }
    frame++;
    t += DT;
  }

  return {
    persona: p,
    get now() { return t; },
    /** @returns {object|undefined} for a 'speak' cue: the voice features this take will have */
    cue(c) {
      if (c.type === 'idle') take = null;
      if (c.type !== 'speak') return undefined;
      take = scriptTake(c);
      return takeVoice(rv, voice, c.isLie ? c.relief?.voice ?? 1 : 0, !!c.first);
    },
    /** @returns {Array<object>} events generated since the last call */
    advance(toMs) {
      out.length = 0;
      while (t <= toMs) step();
      return out.slice();
    },
  };
}

/**
 * Play a whole round instantly (for tests and accuracy runs).
 * `voice` holds the voice features per line: pass it to analyzeRound() to include them.
 * @returns {{recorder, lieIndex, sim, voice}}
 */
export function simulateRound({ seed, skill = 'normal', plan, Recorder, lieIndex = null }) {
  const sim = createSim({ seed, skill, plan });
  const r = rng(seed ^ 0x9e3779b9);
  const lie = lieIndex ?? Math.floor(r() * plan.statements);
  const rec = new Recorder();
  const run = (ms) => { for (const e of sim.advance(sim.now + ms)) rec.add(e); };
  const voice = [];
  run(plan.warmupMs);
  for (let i = 0; i < plan.statements; i++) {
    run(plan.readyMs);
    voice[i] = sim.cue({ type: 'speak', isLie: i === lie, first: i === 0 });
    rec.mark(i, sim.now, plan);
    run(plan.speakMs + plan.afterMs + 500);
  }
  return { recorder: rec, lieIndex: lie, sim, voice };
}

/** Retake of the lie in a running sim. `relief` scales each tell (1 = unchanged, 0 = gone). Returns its voice features. */
export function simulateRetake({ sim, recorder, plan, relief }) {
  const run = (ms) => { for (const e of sim.advance(sim.now + ms)) recorder.add(e); };
  run(plan.readyMs);
  const voice = sim.cue({ type: 'speak', isLie: true, first: false, relief });
  recorder.markRetake(sim.now, plan);
  run(plan.speakMs + plan.afterMs + 500);
  return voice;
}
