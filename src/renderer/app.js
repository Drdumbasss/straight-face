// src/renderer/app.js — the game flow and everything drawn on screen.
// Signals come from ONE interface (see src/signals/emitter.js). This file does not know or
// care whether the source is the live Presage SDK or the demo simulator, except to label it.
import { PLAN, Recorder, analyzeRound, coachLie, coachRetake, signalCoverage } from '../core/round.js';
import { PRINCIPLES, NOT_MEASURED } from '../core/tells.js';
import { MIN_VOICED_SEC, voicedSeconds, trimToVoiced, normalizePeak, voiceFeatures, cleanTranscript } from '../core/voice.js';
import * as Voice from './voice.js';
import { SimulatedSource } from '../signals/simulated.js';
import { SmartSpectraSource, listCameras } from '../signals/smartspectra.js';

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CANCEL = Symbol('cancel');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const DEMO_LINES = ['I once swam with a whale shark', 'My first job was in a bakery', 'I have never broken a bone', 'Last summer I hiked for six days'];
const STARTERS = ['I once …', 'My first job was …', 'I have never …', 'Last summer I …'];
const BLANK_LINES = ['', '', '', ''];
const GROUP_LABEL = { breath: 'Breathing', pulse: 'Pulse', eyes: 'Eyes', delivery: 'Delivery', voice: 'Voice', head: 'Head', face: 'Face' };
// which simulated habit each measured tell belongs to (demo mode only: lets a coached retake improve)
const SIM_TELL = { holdSec: 'hold', breathDepth: 'hold', afterSigh: 'sigh', pulse: 'pulse', blinkRate: 'blink', blinkAfter: 'blink', stareSec: 'blink',
  startDelay: 'slowStart', talkTime: 'short', pauseSec: 'pause', headMove: 'freeze', browMove: 'freeze', lipHeight: 'lips', smileDrop: 'smile',
  voicePitch: 'voice', voicePitchVar: 'voice', voiceLoud: 'voice' };

const S = {
  cfg: { hasKey: false, autoplay: false, speed: 1, shots: false, voice: false, modelReady: false },
  mode: 'none', pending: 'demo', source: null, recorder: new Recorder(), token: 0,
  lines: [...DEMO_LINES], demoLie: 0, lie: null, analysis: null, coach: null, attempt: 0, relief: {},
  // voice: is the microphone open this session; round: goes up with every round, so a late transcript never lands in the next one
  voiceLoaded: false, voice: false, round: 0, heard: [], heardState: [],
  // how each line sounded (pitch, pitch movement, loudness), the pending measurements, and the same for the retake
  voiceFeat: [], voiceReady: [], retakeVoice: null, soundTicks: 0,
  lag: {}, pulseDelay: 0, deviceId: null, camHeight: 480, lastStatus: null, startedAt: 0,
  // what the house can see: framing warnings from the SDK, and how bright the camera picture is (see "sight" below)
  sight: null, warm: false, breathAt: 0, hintTimer: 0,
  live: { breath: [], pulseTrace: [], blink: [], talk: [], face: [], pulse: null, breathRate: null, expr: null, seen: new Set() },
};

function go(screen) {
  document.body.dataset.screen = screen;
  if (screen === 'title' || screen === 'consent' || screen === 'lines') $('bar-mid').textContent = ''; // no stale label from the last round
  if (screen !== 'reveal') document.documentElement.style.setProperty('--beam-x', '50%');
}
function toast(msg, ms = 6000) {
  const t = $('toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.timer); toast.timer = setTimeout(() => { t.hidden = true; }, ms);
}
const shot = async (name) => {
  if (!S.cfg.shots) return;
  for (let i = 0; i < 4; i++) { await sleep(700); try { if (await window.stage.shot(name)) return; } catch { /* window not painted yet */ } }
};

/** A live round played by a person: the lines are spoken, so they start empty. Demo and autoplay use DEMO_LINES. */
const spokenRound = () => S.mode === 'live' && !S.cfg.autoplay;
/** What to call line i. The transcript can be wrong or missing; the round never depends on it. */
const label = (i) => (S.lines[i] ? (spokenRound() ? `“${S.lines[i]}”` : S.lines[i]) : S.heardState[i] === 'pending' ? 'Writing it down…' : `Line ${i + 1} (not heard clearly)`);
const devicesOff = () => (S.voice ? 'Camera and microphone off' : 'Camera off');

// ------------------------------------------------------------------ source handling
function setMode(mode) {
  S.mode = mode; document.body.dataset.mode = mode;
  const stamp = $('mode-stamp');
  document.body.dataset.voice = mode === 'live' && S.voice ? 'on' : 'off'; // shows the Voice row in the rail
  stamp.hidden = mode === 'none';
  stamp.dataset.kind = mode;
  stamp.textContent = mode === 'live' ? (S.voice ? 'Live · camera + mic on' : 'Live · camera on') : 'Demo · simulated signals';
  $('btn-end').hidden = mode === 'none';
  $('source-line').textContent = mode === 'live'
    ? `Presage SmartSpectra SDK ${SmartSpectraSource.sdkVersion} · live camera`
    : mode === 'demo' ? 'Demo mode · invented performer · not a real reading' : '';
}

function onEvent(ev) {
  S.recorder.add(ev);
  if (S.source) S.lag[ev.kind] = S.source.now() - ev.t; // how late this kind of signal arrives, in ms
  const L = S.live;
  L.seen.add(ev.kind);
  if (ev.kind === 'breath' && !S.breathAt) S.breathAt = performance.now();
  if (ev.kind === 'breath') L.breath.push(ev);
  else if (ev.kind === 'pulseTrace') L.pulseTrace.push(ev);
  else if (ev.kind === 'blink') L.blink.push(ev);
  else if (ev.kind === 'talk') L.talk.push(ev);
  else if (ev.kind === 'face') L.face.push(ev);
  else if (ev.kind === 'pulse') L.pulse = ev;
  else if (ev.kind === 'breathRate') L.breathRate = ev;
  else if (ev.kind === 'expr') L.expr = ev;
}
function trimLive() {
  const cut = (S.source?.now() ?? 0) - 15000;
  for (const k of ['breath', 'pulseTrace', 'blink', 'talk', 'face']) {
    const a = S.live[k];
    let i = 0; while (i < a.length && a[i].t < cut) i++;
    if (i) a.splice(0, i);
  }
}

async function startSource(mode) {
  await stopSource();
  S.recorder = new Recorder();
  S.live = { breath: [], pulseTrace: [], blink: [], talk: [], face: [], pulse: null, breathRate: null, expr: null, seen: new Set() };
  S.soundTicks = 0; S.breathAt = 0; S.lastStatus = null; Q.bad = false;
  resetSight();
  $('halo').style.transform = ''; $('halo').style.opacity = '';
  let src;
  if (mode === 'live') {
    // the microphone opens here, after stopSource() has closed the old one, so a camera switch reopens it
    if (S.voiceLoaded) {
      try { await Voice.open(); S.voice = true; } catch (e) { window.stage.log(`microphone not opened: ${e?.name}`); toast(Voice.micProblem(e), 14000); }
    }
    const apiKey = await window.stage.key();
    src = new SmartSpectraSource({ apiKey, deviceId: S.deviceId, telemetry: false, height: S.camHeight });
  } else {
    // the demo performer is an easy read on purpose, so the demo always has something to coach
    src = new SimulatedSource({ plan: PLAN, speed: S.cfg.speed, skill: 'obvious' });
  }
  src.on('event', onEvent);
  src.on('status', (st) => {
    if (st.state !== S.lastStatus?.state || st.code !== S.lastStatus?.code) window.stage.log(`status ${st.state} ok=${st.ok} code=${st.code ?? ''} ${st.hint}`);
    onStatus(st);
  });
  src.on('fps', (f) => window.stage.log(`fps processed=${f.processed.toFixed(1)} dropped=${f.dropped.toFixed(1)} size=${f.width}x${f.height} nominal=${f.nominal} packets/s=${f.packets.toFixed(1)} bytes=${Math.round(f.bytes)} handle-ms=${f.ms.toFixed(2)} lag-ms ${Object.entries(S.lag).map(([k, v]) => `${k}:${Math.round(v)}`).join(' ')}`));
  src.on('stream', (stream) => { $('preview').srcObject = stream; });
  src.on('error', (e) => {
    window.stage.log(`source error code=${e.code} retryable=${e.retryable}: ${e.message} | raw: ${e.raw || ''}`);
    // a live error ends the round: the reading would have a hole in it
    const tooSlow = e.code === 14 && S.camHeight !== 480;
    if (tooSlow) S.camHeight = 480; // next try uses a smaller picture, which is much lighter on the computer
    endSession().then(() => { begin('live'); toast(`${e.message} The camera is off. ${tooSlow ? 'The next try will use a lighter camera setting. ' : ''}Press the button to try again.`, 14000); });
  });
  S.source = src;
  setMode(mode);
  S.startedAt = performance.now();
  S.hintTimer = setInterval(paintHint, 400);
  await src.start();
}
async function stopSource() {
  S.token++;
  Voice.close(); S.voice = false;
  clearInterval(S.hintTimer); S.warm = false;
  if (S.source) { try { await S.source.stop(); } catch { /* ignore */ } }
  S.source = null; $('preview').srcObject = null; setMode('none');
  delete document.body.dataset.fill; guide(''); // the footlights go down with the camera
}
/** Erase every reading and transcript held in memory. */
function forget() {
  S.round++; S.heard = []; S.heardState = []; S.lines = [...BLANK_LINES];
  S.voiceFeat = []; S.voiceReady = []; S.retakeVoice = null; S.readBad = [];
  S.recorder = new Recorder(); S.analysis = null; S.coach = null; S.lie = null; S.attempt = 0; S.relief = {};
}

// ------------------------------------------------------------------ sight: what the house can see of the player
// For each framing problem the SDK reports: [what to do, why, short line under the picture, part of the outline to light].
const FRAMING = {
  noFace: ['Sit in front of the camera and look at it.', 'The house cannot see a face yet.', 'No face in the picture yet', 'head'],
  manyFaces: ['Only one person can be on stage.', 'Ask the other person to step out of the picture.', 'More than one face in the picture', 'head'],
  offCentre: ['Move to the middle of the picture.', 'Fit your head in the outline.', 'Move to the middle', 'head'],
  distance: ['Move until your head fits the outline.', 'About an arm\'s length from the camera.', 'Check your distance', 'head'],
  dark: ['Too dark. Put a light in front of you.', 'A desk lamp or a window in front of you is enough. Light from behind you does not help.', 'Too dark: light your face', ''],
  bright: ['Too bright. Soften the light.', 'Turn the lamp down, or move it to the side.', 'Too bright', ''],
  chest: ['Sit back until your shoulders reach the line.', 'The house reads breathing from your chest and shoulders.', 'Shoulders on the line', 'chest'],
  tuning: ['Hold still. The camera is adjusting.', 'A second or two.', 'Camera is adjusting', ''],
  slow: ['The camera is running too slow.', 'Close other apps that use the camera or keep the computer busy. If it stays slow, the round stops.', 'Camera too slow', ''],
  motion: ['Sit still for a few seconds.', 'The readings need a steady picture.', 'Too much movement', ''],
  close: ['Too close. Sit back until your head fits the outline.', 'About an arm\'s length from the camera.', 'Too close: sit back', 'head'],
  far: ['Too far. Move closer until your head fills the outline.', 'About an arm\'s length from the camera.', 'Too far: move closer', 'head'],
  high: ['Your face is too high. Tilt the camera up a little.', 'Or sit a little lower. Your head belongs inside the outline.', 'Face too high in the picture', 'head'],
  low: ['Your face is too low. Tilt the camera down a little.', 'Or sit up taller. Your head belongs inside the outline.', 'Face too low in the picture', 'head'],
  turned: ['Turn your face to the camera.', 'Chin level, nose towards the camera.', 'Face the camera', 'head'],
  other: ['Fit your head in the outline, shoulders on the line.', 'The house cannot read you well yet.', 'Adjust your position', ''],
};
// The camera picture measures dark, although the SDK has not complained: advice, in softer words than the SDK's own "too dark".
const DIM = ['Your picture is dark. Put a light in front of you.', 'A desk lamp or a window in front of you is enough. Light from behind you does not help.', 'Dark picture: light on your face helps'];
// the same problem when the picture is also dark: light is then the likelier cause
const FRAMING_DARK = {
  noFace: ['Turn on a light in front of you.', 'It is too dark for the house to find your face.'],
  chest: ['Sit back, and add light.', 'The house cannot make out your chest and shoulders. Shoulders on the line, a light in front of you.'],
  slow: ['Add light. The camera is too slow in the dark.', 'Webcams slow down in a dark room. Turn on a lamp in front of you. If it stays slow, the round stops.'],
};
function resetSight() { S.sight = { badSince: 0, okSince: 0, active: false, everOk: false, issue: '', shown: '', shownAt: 0, light: null, dark: false, lowRun: 0, highRun: 0, tick: 0 }; }
resetSight();
// How long the SDK reported a framing problem during the current take. A line that was read badly
// (the player moved, covered the face, left the frame) can stand out for that reason alone, so it is never "called".
const Q = { bad: false, at: 0, badMs: 0, from: 0 };
function tally(bad) { const now = performance.now(); if (Q.bad) Q.badMs += now - Q.at; Q.bad = bad; Q.at = now; }
function tallyStart() { tally(Q.bad); Q.badMs = 0; Q.from = performance.now(); }
function tallyShare() { tally(Q.bad); const total = performance.now() - Q.from; return total > 0 ? Math.min(1, Q.badMs / total) : 0; }
function onStatus(st) {
  S.lastStatus = st;
  if (st.state !== 'running' || st.code == null) return;
  tally(!st.ok);
  const now = performance.now(), V = S.sight;
  if (st.ok) { V.everOk = true; if (!V.okSince) V.okSince = now; if (!V.active) V.badSince = 0; } // a warning that ended before it counted is dropped
  else { V.okSince = 0; if (!V.badSince) V.badSince = now; V.issue = st.issue || 'other'; }
}
/**
 * The framing problem to coach on right now, '' when there is none. A warning must last 0.8 s before it counts,
 * it stays until the SDK has been content for 2.5 s, and one warning is shown for at least 1.5 s before another
 * replaces it. So the screen never flickers between "good" and "fix this", or between two things to fix.
 */
function issue() {
  const now = performance.now(), V = S.sight;
  if (!V.active && V.badSince && now - V.badSince > 800) { V.active = true; V.shown = V.issue; V.shownAt = now; }
  if (V.active && V.okSince && now - V.okSince > 2500) { V.active = false; V.badSince = 0; }
  if (V.active && V.shown !== V.issue && now - V.shownAt > 1500) { V.shown = V.issue; V.shownAt = now; }
  return V.active ? V.shown : '';
}
const facing = (is) => (S.sight.dark && FRAMING_DARK[is]) || FRAMING[is] || FRAMING.other;
/** Show the head-and-shoulders outline over the picture: 'wait' (plain), 'head' or 'chest' (that part lit), 'ok', or '' (hidden). */
function guide(part) {
  const p = $('portrait');
  if ((p.dataset.guide || '') === part) return;
  if (part) p.dataset.guide = part; else delete p.dataset.guide;
}
/** The line under the picture: one short, true status. Written only when it changes. */
function paintHint() {
  if (!S.source) return;
  const st = S.lastStatus, el = $('hint');
  let text = st?.hint || '\u00a0', tone = st?.ok ? 'ok' : '', part = '';
  if (S.mode === 'live' && st?.state === 'running') {
    const is = issue(), breathing = S.live.seen.has('breath');
    if (is) { text = FRAMING[is]?.[2] || FRAMING.other[2]; tone = 'fix'; part = FRAMING[is]?.[3] || ''; }
    else if (S.sight.dark && !S.live.seen.has('pulse')) { text = DIM[2]; tone = 'fix'; }
    else if (breathing) { text = 'Reading you. Hold steady.'; tone = 'ok'; }
    else if (S.sight.everOk) { text = 'Framing is good. Hold steady.'; tone = 'ok'; } // also during a warning too young to count
    else { if (st.code != null) text = 'Looking for you…'; tone = ''; }
    // the outline shows while the house is still looking for the player, flashes green when breathing arrives, and comes back only for a framing problem
    if (!part && S.warm && !breathing) part = 'wait';
    if (!part && S.warm && S.breathAt && performance.now() - S.breathAt < 1800) part = 'ok';
  }
  guide(part);
  if (el.textContent !== text) el.textContent = text;
  if (el.dataset.tone !== tone) el.dataset.tone = tone;
}
// How bright the camera picture is, 0 to 255, where the head outline sits (so a dark room behind a lit face does not count as dark).
// Measured about once a second, in warm-up only.
const lightCanvas = document.createElement('canvas'); lightCanvas.width = 16; lightCanvas.height = 12;
const lightCtx = lightCanvas.getContext('2d', { willReadFrequently: true });
function sampleLight() {
  const v = $('preview'), V = S.sight;
  if (!v.videoWidth) return;
  try {
    const vis = Math.min(1, 0.75 / (v.videoWidth / v.videoHeight)); // the oval shows this share of the picture's width, from the middle
    lightCtx.drawImage(v, v.videoWidth * ((1 - vis) / 2 + vis / 3), v.videoHeight * 0.2, v.videoWidth * vis / 3, v.videoHeight * 0.33, 0, 0, 16, 12);
    const d = lightCtx.getImageData(0, 0, 16, 12).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    V.light = sum / (d.length / 4);
  } catch { return; } // the picture is not ready yet
  // dark after two low readings in a row, not dark after three clearly higher ones: no flicker around the line
  if (V.light < 75) { V.lowRun++; V.highRun = 0; } else if (V.light > 95) { V.highRun++; V.lowRun = 0; } else { V.lowRun = 0; V.highRun = 0; }
  const was = V.dark;
  if (V.lowRun >= 2) V.dark = true; else if (V.highRun >= 3) V.dark = false;
  if (was !== V.dark || V.tick % 15 === 1) window.stage.log(`light on the face area ${Math.round(V.light)} of 255${V.dark ? ' (dark)' : ''}`);
}

// ------------------------------------------------------------------ live drawing
/** Write into an element only when the content changes: the stage loop runs every frame while the camera is measured. */
const say = (id, text) => { const el = $(id); if (el.textContent !== text) el.textContent = text; };
const sayHtml = (id, html) => { const el = $(id); if (el.shown !== html) { el.shown = html; el.innerHTML = html; } };
const fit = (c) => { const g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height); return g; };
function drawLine(g, pts, w, h, t0, span, lo, hi, color, width = 2.4) {
  if (pts.length < 2) return;
  g.beginPath();
  pts.forEach((p, i) => {
    const x = ((p.t - t0) / span) * w, y = h - 6 - ((p.v - lo) / (hi - lo || 1)) * (h - 12);
    if (i) g.lineTo(x, y); else g.moveTo(x, y);
  });
  g.strokeStyle = color; g.lineWidth = width; g.lineJoin = 'round'; g.shadowColor = color; g.shadowBlur = 10; g.stroke(); g.shadowBlur = 0;
}
/** Voice row: a bar moved with transform only, at most ~15 times a second. Also lights the warm-up chip. */
let meterAt = 0;
function drawVoice() {
  const t = performance.now();
  if (!S.voice || t - meterAt < 66) return;
  meterAt = t;
  const l = Voice.level();
  if (!l) return;
  if (l.sound && ++S.soundTicks === 3) S.live.seen.add('voice'); // three ticks, so one click does not count
  const db = 20 * Math.log10(l.rms || 1e-6);
  $('voice-level').style.transform = `scaleX(${Math.max(0, Math.min(1, (db + 60) / 50)).toFixed(3)})`; // -60 dB empty, -10 dB full
}
let breathRange = null;
function draw() {
  requestAnimationFrame(draw);
  if (document.body.dataset.screen !== 'stage' || !S.source) return;
  trimLive();
  drawVoice();
  const now = S.source.now(), L = S.live;

  // breathing: 12 s of the chest line
  {
    const c = $('c-breath'), g = fit(c), span = 12000, t0 = now - span;
    const pts = L.breath.filter((e) => e.t >= t0).map((e) => ({ t: e.t, v: e.chest ?? e.abdomen ?? 0 }));
    if (pts.length > 10) {
      const vs = pts.map((p) => p.v), lo = Math.min(...vs), hi = Math.max(...vs);
      breathRange = breathRange ? { lo: Math.min(lo, breathRange.lo * .98 + lo * .02), hi: Math.max(hi, breathRange.hi * .98 + hi * .02) } : { lo, hi };
      const pad = (breathRange.hi - breathRange.lo) * .15 || 1;
      g.strokeStyle = '#2a231e'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, c.height / 2); g.lineTo(c.width, c.height / 2); g.stroke();
      drawLine(g, pts, c.width, c.height, t0, span, breathRange.lo - pad, breathRange.hi + pad, '#6fd3c4', 3);
      const last = pts.at(-1).v, mid = (breathRange.hi + breathRange.lo) / 2, half = (breathRange.hi - breathRange.lo) / 2 || 1;
      const b = Math.max(-1, Math.min(1, (last - mid) / half)); // the stage light widens as the chest rises
      $('beam').style.transform = `translateX(-50%) scaleX(${(1 + b * 0.1).toFixed(3)})`;
      if (S.mode === 'demo') $('mannequin').style.transform = `scale(${(1 + b * 0.012).toFixed(4)})`;
      say('f-breath', 'chest movement, live');
    }
    const br = L.breathRate && L.breathRate.confidence > 0 ? L.breathRate.value : null;
    sayHtml('v-breath', br ? `${Math.round(br)}<small>/MIN</small>` : (pts.length > 10 ? '<small>LIVE</small>' : '–'));
  }
  // pulse: 6 s of the pulse wave + the SDK's averaged number
  {
    // the live SDK delivers the pulse wave about a second late, in small chunks: draw it that much behind "now" so it scrolls smoothly
    S.pulseDelay = Math.max(S.pulseDelay * 0.995, (S.lag.pulseTrace ?? 0) + 250);
    const c = $('c-pulse'), g = fit(c), span = 6000, t0 = now - S.pulseDelay - span;
    const pts = L.pulseTrace.filter((e) => e.t >= t0).map((e) => ({ t: e.t, v: e.value }));
    if (pts.length > 10) {
      const vs = pts.map((p) => p.v), lo = Math.min(...vs), hi = Math.max(...vs);
      drawLine(g, pts, c.width, c.height, t0, span, lo, hi, '#ff6b5e', 2.2);
      const recent = pts.slice(-3).reduce((s, p) => s + p.v, 0) / 3;
      // The ring round the picture swells with the pulse wave. Live, its brightness holds steady: in a dim room the screen
      // lights the face that is being measured, so it must not flicker at heart rate. The demo has no camera and keeps the glow.
      const beat = Math.max(0, Math.min(1, (recent - lo) / (hi - lo || 1))), halo = $('halo').style;
      halo.transform = `scale(${(1 + 0.035 * beat).toFixed(4)})`;
      if (S.mode === 'demo') halo.opacity = (0.45 + 0.55 * beat).toFixed(2);
    }
    const fresh = L.pulse && now - L.pulse.t < 6000; // never show an old number as if it were live
    sayHtml('v-pulse', fresh ? `${Math.round(L.pulse.value)}<small>BPM</small>` : '–');
    say('f-pulse', fresh ? '12-second average from the SDK' : L.pulse ? 'pulse lost: hold still, face the light' : (pts.length > 10 ? 'pulse wave live, number needs a few more seconds' : 'finding your pulse (takes 10–20 s)'));
  }
  // face: blink ticks, talking bar, head movement
  {
    const c = $('c-face'), g = fit(c), span = 12000, t0 = now - span, w = c.width, h = c.height;
    const X = (t) => ((t - t0) / span) * w;
    const face = L.face.filter((e) => e.t >= t0);
    if (face.length > 4) {
      const sp = [];
      for (let i = 2; i < face.length; i++) {
        const a = face[i - 2], b = face[i];
        sp.push({ t: b.t, v: Math.hypot(b.headX - a.headX, b.headY - a.headY) / (b.scale || 1) / Math.max(1, b.t - a.t) * 1000 });
      }
      let ema = 0; const sm = sp.map((p) => ({ t: p.t, v: (ema = ema * .8 + p.v * .2) }));
      drawLine(g, sm, w, h - 16, t0, span, 0, Math.max(.25, ...sm.map((p) => p.v)), '#8a7556', 1.6);
    }
    g.fillStyle = '#ffcf8a';
    let prev = null;
    for (const e of L.talk) { if (e.t < t0) { prev = e; continue; } if (prev && prev.on) g.fillRect(X(Math.max(prev.t, t0)), h - 9, Math.max(1, X(e.t) - X(Math.max(prev.t, t0))), 5); prev = e; }
    g.fillStyle = '#efe6d6';
    let was = false;
    for (const e of L.blink) { if (e.on && !was && e.t >= t0) g.fillRect(X(e.t) - 1, 6, 2.5, h - 26); was = e.on; }
    const talking = L.talk.at(-1)?.on;
    let word = talking ? 'talking' : 'quiet';
    if (L.expr && now - L.expr.t < 4000) {
      const top = Object.entries(L.expr.scores).sort((a, b) => b[1] - a[1])[0];
      if (top && top[1] > 45 && top[0] === 'happy') word = 'smiling'; // other expression words are too unreliable while talking to show on screen
    }
    sayHtml('v-face', face.length > 4 || L.talk.length ? `<small class="word">${word.toUpperCase()}</small>` : '–');
  }
  // demo performer puppet
  if (S.mode === 'demo') {
    const f = L.face.at(-1), blink = L.blink.at(-1)?.on, talk = L.talk.at(-1)?.on;
    $('m-eye-l').setAttribute('ry', blink ? 1 : 6); $('m-eye-r').setAttribute('ry', blink ? 1 : 6);
    if (f) {
      $('m-mouth').setAttribute('ry', talk ? 3 + f.lipGap * 260 : Math.max(1.5, 3 - (0.13 - f.lipHeight) * 60));
      $('m-mouth').setAttribute('rx', 14 + (f.mouthWidth - 0.5) * 90);
      $('m-brows').setAttribute('transform', `translate(0 ${-(f.brow - 0.062) * 500})`);
      $('m-face').setAttribute('transform', `translate(${(f.headX / 640 - 0.5) * 140} ${(f.headY / 480 - 0.45) * 160})`);
    }
  }
}

// ------------------------------------------------------------------ stage phases
function setCard({ no, text, phase, note = '', phaseKey = '' }) {
  $('script-no').textContent = no; $('script-text').textContent = text; $('phase').textContent = phase;
  $('script-note').textContent = note; $('script').dataset.phase = phaseKey; $('timer-fill').style.transform = 'scaleX(0)';
}
function runPhase(ms, token) {
  return new Promise((resolve, reject) => {
    const start = S.source.now();
    const iv = setInterval(() => {
      if (token !== S.token || !S.source) { clearInterval(iv); reject(CANCEL); return; }
      const p = (S.source.now() - start) / ms;
      $('timer-fill').style.transform = `scaleX(${Math.min(1, Math.max(0, p)).toFixed(4)})`;
      if (p >= 1) { clearInterval(iv); resolve(); }
    }, 40);
  });
}
function setMarks(html) { sayHtml('marks', html); }
function lineMarks(current) {
  setMarks(S.lines.map((_, i) => `<li data-state="${i < current ? 'done' : i === current ? 'now' : ''}">${i + 1}</li>`).join(''));
}

/** Warm-up lamps: one per signal, in its own colour. Off, waiting (the next one the house is looking for) or on. */
function lamps() {
  const seen = S.live.seen;
  const rows = [['face', 'Face', seen.has('face') || seen.has('blink') || seen.has('talk')], ['breath', 'Breathing', seen.has('breath')],
    ['pulse', 'Pulse', seen.has('pulse')], ...(S.voice ? [['voice', 'Voice', seen.has('voice')]] : [])]; // Voice is information only: the warm-up never waits for it
  const next = rows.find(([kind, , on]) => kind !== 'voice' && !on)?.[0];
  setMarks(rows.map(([kind, name, on]) => `<li class="check" data-kind="${kind}" data-state="${on ? 'done' : kind === next ? 'wait' : ''}">${name}</li>`).join(''));
}
/**
 * The warm-up card, live mode: the one thing to do next, from what the house can actually see.
 * W.clock is 'wait' (no breathing seen yet, the 20 s have not started), 'run' or 'pulse'.
 */
function coach(W) {
  const V = S.sight, seen = S.live.seen, is = issue(), waited = performance.now() - W.t0;
  let no = 'Warm-up · 20 seconds', phase = 'Warming up', key = '', text, note;
  if (W.clock === 'wait') {
    no = 'Find your light'; key = 'wait'; phase = is ? 'Waiting for you' : 'Waiting for breathing';
    if (is) [text, note] = facing(is);
    else if (V.dark) [text, note] = DIM; // the app's own measurement of the picture: advice, not an error
    else if (V.everOk) [text, note] = ['Good. Stay like that and breathe normally.', 'The 20-second warm-up starts when the house can see you breathe. Usually a few seconds.'];
    else [text, note] = ['Fit your head in the outline, shoulders on the line.', 'Then sit still and breathe normally. The 20-second warm-up starts when the house can see you breathe.'];
    if (waited > 20000) { // say how long is left; a named problem keeps its own advice
      const left = `It starts without breathing in ${Math.max(1, Math.ceil((45000 - waited) / 1000))} s.`;
      if (is) note = `${note} ${left}`;
      else {
        if (!V.dark) text = 'The house still cannot see you breathe.';
        note = `Check three things: shoulders on the line, a light in front of you, still for five seconds. ${left}`;
      }
    }
  } else if (is) [text, note] = facing(is);
  else if (W.gaveUp && !seen.has('breath')) [text, note] = ['Starting without your breathing.', 'The house will use what it can read, and may not have enough to guess. To set up again, press End session, top right.'];
  else if (W.clock === 'pulse') [text, note] = ['Hold still a little longer.', 'The pulse number needs about ten seconds of a still, well-lit face. The first line starts in a few seconds either way.'];
  else {
    text = 'Sit still and breathe normally.';
    note = V.dark ? 'It is still dark. A lamp in front of you helps much more than the screen can.'
      : S.voice && !seen.has('voice') ? 'Say a quick "hello" so the house can check your microphone.'
        : seen.has('pulseTrace') ? 'The ring round your picture swells with your pulse. The first line comes when the bar is full.'
          : 'The beam above you moves with your breathing. The first line comes when the bar is full.';
  }
  if (W.clock === 'pulse') { phase = 'Finding your pulse'; key = 'pulse'; }
  say('script-no', no); say('script-text', text); say('phase', phase); say('script-note', note);
  if ($('script').dataset.phase !== key) $('script').dataset.phase = key;
}
async function warmup(token) {
  const live = S.mode === 'live';
  const W = { clock: 'wait', t0: performance.now(), gaveUp: false };
  $('bar-mid').textContent = 'Warm-up';
  setCard(live ? { no: 'Find your light', text: 'Fit your head in the outline, shoulders on the line.', phase: 'Waiting for you', phaseKey: 'wait' }
    : { no: 'Warm-up · 20 seconds', text: 'The performer sits still and breathes normally.', phase: 'Warming up',
      note: 'The house finds breathing and pulse before the first line.' });
  let failed = false;
  const tick = () => {
    try {
      lamps();
      if (!live) return;
      if (S.sight.tick++ % 3 === 0) sampleLight();
      // Footlights: they come up once, here, when the picture measures dark, and then stay exactly as they are until
      // the camera goes off. A change of light during a take would show up in the readings.
      if (S.sight.dark && !document.body.dataset.fill && (W.clock === 'wait' || performance.now() - W.ranAt < 5000)) {
        document.body.dataset.fill = 'on'; window.stage.log('footlights up: the face area of the camera picture is dark');
      }
      coach(W);
    } catch (e) { // the guidance on screen must never be able to stop a round
      if (!failed) { failed = true; console.error(e); window.stage.log(`warm-up guidance error: ${e?.message || e}`); }
    }
  };
  S.warm = true;
  tick();
  const iv = setInterval(tick, 300);
  try {
    if (live) { // let the user pick another camera while warming up (phone as webcam, USB cam…)
      listCameras().then((cams) => {
        if (cams.length < 2) return;
        $('sel-cam').innerHTML = cams.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
        const using = S.deviceId || S.source?.deviceId; if (using) $('sel-cam').value = using;
        $('cam-pick').hidden = false;
      }).catch(() => {});
      // wait (up to 45 s) for the first breathing samples before starting the warm-up clock
      while (!S.live.seen.has('breath') && performance.now() - W.t0 < 45000) { if (token !== S.token) throw CANCEL; await sleep(200); }
      W.gaveUp = !S.live.seen.has('breath');
      if (W.gaveUp) window.stage.log('warm-up: no breathing after 45 s, starting without it');
    }
    W.clock = 'run'; W.ranAt = performance.now();
    $('script').dataset.phase = '';
    await runPhase(PLAN.warmupMs, token);
    // the pulse number needs ~10 s of clean signal; give it a little longer if it is not in yet
    for (let k = 0; k < 15 && !S.live.seen.has('pulse'); k++) {
      W.clock = 'pulse'; say('phase', 'Finding your pulse'); $('script').dataset.phase = 'pulse';
      await runPhase(1000, token);
    }
  } finally { clearInterval(iv); S.warm = false; $('cam-pick').hidden = true; }
}

/** After a take, fast part: decode the sound and measure the voice on it, exactly as loud as it was recorded. */
async function readClip(clip, name) {
  try {
    const pcm = await clip.pcm(), t = performance.now();
    const voice = voiceFeatures(pcm, { cueOffsetSec: Voice.KEEP_BEFORE_CUE / 1000 });
    window.stage.log(`${name}: voice ${voice.voicePitch == null ? 'not clear enough to measure' : 'measured'} (${Math.round(performance.now() - t)} ms)`);
    return { pcm, voice };
  } catch (e) { window.stage.log(`${name}: sound not readable (${e?.name})`); return { pcm: null, voice: null }; }
}
/** Never let a stuck decoder hold up the game: after 4 s the round goes on without the voice numbers. */
const within4s = (p) => Promise.race([p, sleep(4000)]);
/**
 * Both parts run during the next "Get ready", never inside a measured window.
 * S.voiceReady[i] = voice measured (awaited before the reveal). S.heard[i] = text written down (slow, stays in the background).
 */
function processLine(i, clip) {
  const round = S.round;
  S.heardState[i] = 'pending';
  const read = readClip(clip, `line ${i + 1}`);
  S.voiceReady[i] = read.then(({ voice }) => { if (round === S.round) S.voiceFeat[i] = voice; });
  S.heard[i] = read.then(({ pcm }) => queueTranscript(i, round, pcm));
}
/** Slow part: sound -> text on this computer (about 2 s). Whisper gets a louder copy, because automatic gain is off. */
async function queueTranscript(i, round, pcm) {
  let text = '';
  try {
    if (pcm && voicedSeconds(pcm) >= MIN_VOICED_SEC) text = cleanTranscript((await window.stage.transcribe(normalizePeak(trimToVoiced(pcm)).buffer)).text);
  } catch (e) { window.stage.log(`line ${i + 1}: no transcript (${e?.name})`); }
  if (round !== S.round || S.heardState[i] !== 'pending') return; // cancelled round, or too late
  S.lines[i] = text; S.heardState[i] = 'done';
  paintLabel(i);
}
/** Refresh one card on the reveal screen, if the cards are up. */
function paintLabel(i) {
  const card = $('lineup').children[i];
  if (!card) return;
  card.querySelector('.pick-text').textContent = label(i);
  card.dataset.heard = String(!!S.lines[i]);
}

async function take(i, token, opts = {}) {
  let clip = null;
  if (opts.retake) S.retakeVoice = null;
  // one recording per take; a retake is only measured, not written down
  if (S.voice && spokenRound()) {
    try { clip = Voice.startClip(); } catch (e) {
      window.stage.log(`microphone stopped: ${e?.name}`); Voice.close(); S.voice = false; setMode(S.mode);
      toast(opts.retake ? 'The microphone stopped. This retake is read without your voice.'
        : 'The microphone stopped. The rest of your cards will show line numbers instead of your words.', 9000);
    }
  }
  try {
    await playTake(i, token, clip, opts);
    if (clip) {
      const done = clip; clip = null;
      if (!opts.retake) processLine(i, done);
      else {
        const read = await within4s(readClip(done, 'retake'));
        if (token !== S.token) throw CANCEL;
        S.retakeVoice = read?.voice ?? null;
      }
    }
  } finally { clip?.discard(); } // cancelled mid-line: throw the sound away
}
async function playTake(i, token, clip, { retake = false } = {}) {
  const no = retake ? `Retake ${S.attempt} · line ${i + 1}` : `Line ${i + 1} of ${S.lines.length}`;
  $('bar-mid').textContent = no;
  if (!retake) lineMarks(i);
  // A spoken line is never printed on the card: what the house heard can be wrong. A retake leads with the one fix.
  const line = spokenRound() ? '' : S.lines[i];
  const fix = retake ? (S.coach?.coach?.fix || 'Do it again, exactly like that.') : '';
  const again = retake ? (line ? `The line: “${line}”` : `Say line ${i + 1} again, same words.`) : '';
  setCard({ no, text: fix || line || 'Get your line ready.', phase: 'Get ready', note: again || 'Know your first three words.', phaseKey: 'ready' });
  await runPhase(PLAN.readyMs, token);
  const isLie = retake ? true : i === S.demoLie;
  clip?.cue();
  const simVoice = S.source.cue({ type: 'speak', isLie, first: !retake && i === 0, relief: retake ? S.relief : undefined });
  if (simVoice) { if (retake) S.retakeVoice = simVoice; else S.voiceFeat[i] = simVoice; } // demo only: the performer has no microphone
  if (retake) S.recorder.markRetake(S.source.now(), PLAN); else S.recorder.mark(i, S.source.now(), PLAN);
  tallyStart();
  setCard({ no, text: fix || line || 'Say it out loud.', phase: 'Speak', note: again || (clip ? 'Like telling a friend. The house writes down what it hears.' : 'Say it out loud, like telling a friend.'), phaseKey: 'speak' });
  if (S.cfg.shots && (i === 1 || retake)) setTimeout(() => shot(retake ? '5b-retake' : '3-take'), 5000 / S.cfg.speed);
  if (S.cfg.shots && i === 0 && !retake) console.log('[dev] signals seen so far:', [...S.live.seen].join(','));
  await runPhase(PLAN.speakMs, token);
  clip?.stop(); // stop only: decoding and Whisper wait until the measured window is over
  setCard({ no, text: fix || line || 'Hold it there.', phase: 'Hold the look', note: 'Stay in the scene. The moment after the line counts too.', phaseKey: 'after' });
  $('timer-fill').style.transform = 'scaleX(0)';
  await runPhase(PLAN.afterMs, token);
  if (!retake) { S.readBad[i] = tallyShare(); if (S.readBad[i] > 0.05) window.stage.log(`line ${i + 1}: the camera could not read you well for ${Math.round(S.readBad[i] * 100)}% of the take`); }
  await runPhase(600, token); // let the last samples arrive
}

async function playRound() {
  const token = ++S.token;
  S.round++; S.heard = []; S.heardState = []; S.voiceFeat = []; S.voiceReady = []; S.retakeVoice = null; S.readBad = [];
  S.lines = spokenRound() ? [...BLANK_LINES] : [...DEMO_LINES];
  $('lineup').innerHTML = '';
  go('stage');
  try {
    await warmup(token);
    for (let i = 0; i < S.lines.length; i++) await take(i, token);
    await reveal(token);
  } catch (e) { if (e !== CANCEL) { console.error(e); toast(`Something went wrong: ${e.message || e}`); } }
}

// ------------------------------------------------------------------ reveal
/** The one thing the player must do next, in the largest type under the cards. */
const askHtml = () => (S.mode === 'demo'
  ? '<span class="ask">Which line was really the lie?</span><span class="ask-how">In demo mode the performer knows.</span>'
  : `<span class="ask">Now tell it: which line was really the lie?</span><span class="ask-how">Click its card.${spokenRound() && S.lines.some(Boolean) ? ' If the words are wrong, go by the number.' : ''}</span>`);
async function reveal(token) {
  const cov = signalCoverage(S.recorder.events);
  await within4s(Promise.all(S.voiceReady)); // line 4 is decoded only now; this does not wait for Whisper
  if (token !== S.token) throw CANCEL;
  S.analysis = analyzeRound(S.recorder, S.voiceFeat, S.readBad);
  const a = S.analysis;
  // the voice alone never carries a guess: each line still needs three readings from the SDK
  const enough = cov.count >= 2 && a.results.every((r) => r.deviations.filter((d) => d.group !== 'voice').length >= 3);
  const readings = S.voiceFeat.some((v) => v?.voicePitch != null) ? 'pulse, breathing, face and voice' : 'pulse, breathing and face';
  $('bar-mid').textContent = 'The reveal';
  $('reveal-eyebrow').textContent = 'The house is deciding';
  $('reveal-head').textContent = 'Which one stood apart?';
  $('reveal-sub').innerHTML = '&nbsp;'; $('reveal-actions').hidden = true; $('reveal-actions').innerHTML = '';
  const lineup = $('lineup');
  lineup.dataset.stage = 'sweep'; lineup.dataset.spoken = String(spokenRound());
  lineup.innerHTML = S.lines.map((text, i) => `
    <button class="pick" data-i="${i}" data-heard="${!!text}">
      <span class="pick-no">${i + 1}</span><span class="pick-heard">The house heard</span><span class="pick-text">${esc(label(i))}</span>
      <span class="pick-score">BLENDS IN<br>${a.scores[i]}</span>
      <span class="pick-tag tag-guess">House guess</span><span class="pick-tag tag-lie">The lie</span>
    </button>`).join('');
  go('reveal');
  const cards = [...lineup.children];
  const aim = (i) => {
    const r = cards[i].getBoundingClientRect();
    document.documentElement.style.setProperty('--beam-x', `${r.left + r.width / 2}px`);
    cards.forEach((c, j) => { c.dataset.lit = String(i === j); });
  };
  if (!enough) {
    $('reveal-head').textContent = 'Not enough signal to guess';
    $('reveal-sub').textContent = 'The house could not read you clearly on enough lines. Check your light and framing, then run it again.';
    $('reveal-actions').innerHTML = '<button class="cta" id="r-again">Run it again</button>';
    $('reveal-actions').hidden = false; $('r-again').onclick = newRound;
    return;
  }
  await sleep(700);
  // the light hunts along the line-up, slows down, and lands
  const path = [0, 1, 2, 3, 2, 1, 0, 1, 2, 3];
  while (path.at(-1) !== a.guess) path.push(path.at(-1) + (a.guess > path.at(-1) ? 1 : -1));
  for (let k = 0; k < path.length; k++) {
    if (token !== S.token) throw CANCEL;
    aim(path[k]);
    await sleep(170 + Math.max(0, k - path.length + 5) * 130);
  }
  await sleep(500);
  cards.forEach((c) => { c.dataset.lit = 'false'; });
  cards[a.guess].dataset.guess = 'true';
  $('reveal-eyebrow').textContent = { clear: 'Clear call', leaning: 'Leaning', coinflip: 'Too close to call' }[a.confidence];
  $('reveal-head').innerHTML = `The house says: line ${a.guess + 1}`;
  // a line the camera read badly stands out for that reason alone: say so instead of calling it
  $('reveal-sub').innerHTML = a.shakyGuess ? `Line ${a.guess + 1} stood out, but the house could not read you well on it: you moved or left the frame. <b>Treat this as a coin flip.</b>` : {
    clear: `On ${readings}, that line was <b>unlike your other three</b>.`,
    leaning: 'That line differed most from your others, <b>but not by much</b>.',
    coinflip: 'Honest answer: your four lines looked alike. <b>This is close to a coin flip.</b>',
  }[a.confidence];
  await shot('4a-guess');
  await sleep(1500);
  if (token !== S.token) throw CANCEL;
  if (S.heardState.includes('pending')) { // the last line may still be with Whisper
    const said = $('reveal-sub').innerHTML;
    $('reveal-sub').innerHTML += '<br>Still writing down what it heard…';
    await Promise.race([Promise.all(S.heard), sleep(15000)]);
    if (token !== S.token) throw CANCEL;
    S.heardState = S.heardState.map(() => 'done'); // anything later than this counts as not heard
    cards.forEach((_, i) => paintLabel(i));
    $('reveal-sub').innerHTML = said;
  }
  lineup.dataset.stage = 'ask';
  $('reveal-sub').innerHTML += askHtml();
  const choose = (i) => {
    S.lie = i; lineup.dataset.stage = 'done'; cards.forEach((c) => { c.onclick = null; });
    cards[i].dataset.lie = 'true';
    const caught = i === a.guess;
    $('reveal-eyebrow').textContent = caught ? 'Caught' : 'Fooled';
    $('reveal-head').textContent = caught ? 'Caught. That line gave you away.' : 'You fooled the house.';
    $('reveal-sub').innerHTML = caught
      ? 'The notes show exactly what set it apart, and one thing to fix.'
      : `It picked line ${a.guess + 1}, a truth. The notes show what your real lie still leaked, if anything.`;
    $('reveal-actions').innerHTML = '<button class="cta" id="r-notes">See the director\'s notes</button>';
    $('reveal-actions').hidden = false; $('r-notes').onclick = () => showNotes();
    shot('4b-reveal').then(() => { if (S.cfg.autoplay) setTimeout(() => $('r-notes').click(), 900); });
  };
  if (S.mode === 'demo') {
    $('reveal-actions').innerHTML = '<button class="cta" id="r-demo">Ask the demo performer</button>';
    $('reveal-actions').hidden = false; $('r-demo').onclick = () => choose(S.demoLie);
    if (S.cfg.autoplay) setTimeout(() => $('r-demo')?.click(), 1200);
  } else {
    cards.forEach((c, i) => { c.onclick = () => choose(i); });
    if (S.cfg.autoplay) setTimeout(() => choose(a.guess), 1500);
  }
}

// ------------------------------------------------------------------ notes
function strip({ refs, value, before = null, fmt, axis, unit = '' }) {
  const all = [...refs, value, ...(before != null ? [before] : [])];
  let lo = Math.min(...all), hi = Math.max(...all);
  const pad = (hi - lo) * 0.18 || Math.abs(hi) * 0.2 || 1; lo -= pad; hi += pad;
  const x = (v) => 14 + ((v - lo) / (hi - lo)) * 232;
  const truthX = refs.reduce((s, v) => s + x(v), 0) / refs.length;
  return `<svg class="strip" viewBox="0 0 260 46" role="img" aria-label="${esc(axis)}">
    <line class="axis" x1="6" x2="254" y1="20" y2="20"/>
    ${refs.map((v) => `<circle class="truth" cx="${x(v).toFixed(1)}" cy="20" r="5"/>`).join('')}
    ${before != null ? `<circle class="ghost-dot" cx="${x(before).toFixed(1)}" cy="20" r="7"/><line class="move" x1="${x(before).toFixed(1)}" x2="${x(value).toFixed(1)}" y1="20" y2="20"/>` : ''}
    <circle class="lie" cx="${x(value).toFixed(1)}" cy="20" r="7"/>
    <text x="${Math.min(236, Math.max(24, x(value))).toFixed(1)}" y="8" text-anchor="middle">${unit ? `${fmt(value)} ${esc(unit)}` : 'THIS LINE'}</text>
    <text x="${truthX.toFixed(1)}" y="42" text-anchor="middle">YOUR TRUTHS</text>
  </svg><p class="tell-axis">${esc(axis)}</p>`;
}
function countUp(el, to, from = 0) {
  const t0 = performance.now(), dur = 900;
  const step = (t) => { const p = Math.min(1, (t - t0) / dur); el.textContent = Math.round(from + (to - from) * (1 - (1 - p) ** 3)); if (p < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}
function verdictText(b) {
  return b >= 85 ? 'Blends in. On these signals the house could not tell this line from your truths.'
    : b >= 60 ? 'Close. A few things still set this line apart.' : 'This line stood out from your truths.';
}
function renderFix(c) {
  if (c.coach) {
    $('fix-text').textContent = c.coach.fix;
    $('fix-why').textContent = `For: ${c.coach.tell.name.toLowerCase()}. One change at a time works better than five.`;
  } else {
    $('fix-text').textContent = 'Nothing to fix. Do it again exactly like that.';
    $('fix-why').textContent = 'No reading on this take stood apart from your truths.';
  }
}
function showNotes() {
  S.attempt = 0; S.relief = {};
  S.coach = coachLie(S.analysis.features, S.lie, 0);
  const c = S.coach;
  $('bar-mid').textContent = "Director's notes";
  $('notes-eyebrow').textContent = "Director's notes";
  $('notes-title').textContent = `Line ${S.lie + 1}`;
  $('notes-heard').textContent = !S.lines[S.lie] ? '' : spokenRound() ? `The house heard: “${S.lines[S.lie]}”` : `“${S.lines[S.lie]}”`;
  $('notes-heard').hidden = !S.lines[S.lie];
  countUp($('score-num'), c.believability);
  $('score-delta').textContent = ''; $('score-delta').dataset.dir = '';
  $('notes-verdict').textContent = verdictText(c.believability);
  $('tells').innerHTML = c.tells.length ? c.tells.map((t) => `
    <article class="tell" data-group="${t.group}">
      <span class="tell-group">${GROUP_LABEL[t.group]}</span>
      <h3 class="tell-name">${esc(t.name)}</h3>
      <p class="tell-what">${esc(t.what)}</p><p class="tell-base">${esc(t.base)}</p>
      ${strip(t)}
      <p class="tell-why">${esc(t.why)}</p>
    </article>`).join('') : '<p class="empty">No tells. This line looked like your truths on everything the app can read.</p>';
  renderFix(c);
  go('notes');
  shot('5-notes').then(() => { if (S.cfg.autoplay) setTimeout(() => $('btn-retake').click(), 800); });
}
async function retake() {
  if (!S.source) { toast('The session has ended. Start a new round.'); return; }
  const token = ++S.token;
  S.attempt++;
  // demo performer "takes the note": the coached habit shrinks a lot, the rest a little
  const coached = S.coach?.coach ? SIM_TELL[S.coach.coach.tell.key] : null;
  for (const k of ['hold', 'sigh', 'pulse', 'blink', 'slowStart', 'short', 'pause', 'freeze', 'lips', 'smile', 'voice']) S.relief[k] = (S.relief[k] ?? 1) * (k === coached ? 0.15 : 0.6);
  go('stage');
  setMarks('');
  try {
    await take(S.lie, token, { retake: true });
    const prev = S.coach;
    const r = coachRetake(S.analysis.features, S.lie, { ...S.recorder.retakeFeatures(), ...S.retakeVoice }, prev, S.attempt);
    S.coach = r;
    $('bar-mid').textContent = `Retake ${S.attempt}`;
    $('notes-eyebrow').textContent = `After retake ${S.attempt}`;
    countUp($('score-num'), r.believability, prev.believability);
    const d = r.delta;
    $('score-delta').textContent = d === 0 ? 'no change' : `${d > 0 ? '▲ +' : '▼ '}${d} from the last take`;
    $('score-delta').dataset.dir = d > 0 ? 'up' : d < 0 ? 'down' : '';
    $('notes-verdict').textContent = verdictText(r.believability);
    const label = { gone: 'Gone', smaller: 'Smaller', same: 'No change', bigger: 'Bigger', lost: 'No reading on this take' };
    const changed = r.changes.map((ch) => `
      <article class="tell" data-group="${prev.tells.find((t) => t.key === ch.key).group}">
        <span class="tell-group">Last take's tell</span>
        <h3 class="tell-name">${esc(ch.name)}</h3>
        ${ch.after != null ? strip({ refs: ch.refs, value: ch.after, before: ch.before, fmt: ch.fmt, axis: ch.axis, unit: ch.unit }) : ''}
        <p class="tell-verdict" data-v="${ch.verdict}">${label[ch.verdict]}${ch.after != null && ch.unit ? ` · ${ch.fmt(ch.before)} → ${ch.fmt(ch.after)} ${esc(ch.unit)}` : ''}</p>
      </article>`);
    const fresh = r.tells.filter((t) => !r.changes.some((ch) => ch.key === t.key)).slice(0, Math.max(0, 3 - changed.length)).map((t) => `
      <article class="tell" data-group="${t.group}">
        <span class="tell-group">New this take</span>
        <h3 class="tell-name">${esc(t.name)}</h3>
        <p class="tell-what">${esc(t.what)}</p><p class="tell-base">${esc(t.base)}</p>${strip(t)}
      </article>`);
    $('tells').innerHTML = [...changed, ...fresh].join('') || '<p class="empty">Clean take. Nothing stood apart from your truths.</p>';
    renderFix(r);
    go('notes');
    await shot(`6-retake-result-${S.attempt}`);
    if (S.cfg.autoplay) { if (S.attempt < 2) setTimeout(() => $('btn-retake').click(), 800); else setTimeout(async () => { if (S.cfg.preview) await previewLive(); window.stage.quit(); }, 800); }
  } catch (e) { if (e !== CANCEL) { console.error(e); toast(`Something went wrong: ${e.message || e}`); } }
}

// ------------------------------------------------------------------ navigation
function newRound() {
  S.token++; forget();
  paintScript(S.pending);
  $('btn-lines').textContent = 'Curtain up';
  S.demoLie = Math.floor(Math.random() * 4);
  go('lines');
}
async function endSession(message) {
  await stopSource(); forget(); go('title');
  document.documentElement.style.setProperty('--beam-x', '50%');
  if (message) toast(message, 4000);
}
/** The briefing screen. Live: what to think of and what happens next; nothing is typed. Demo: the lines the invented performer will "say". */
function paintScript(mode) {
  const live = mode === 'live', on = live && !!S.source, mic = on ? S.voice : S.cfg.voice; // while the camera is on: whether the microphone really opened
  const secs = (ms) => `${Math.round(ms / 1000)} s`, warm = Math.round(PLAN.warmupMs / 1000);
  say('lines-eyebrow', !live ? 'Demo · no camera, no microphone'
    : `${on ? 'Next round' : 'Backstage'} · camera${mic ? ' and microphone are' : ' is'} ${on ? 'still on' : 'off'}`);
  say('lines-head', live ? 'Think of four things about you. Make one a lie.' : 'The demo performer\'s four lines. One is a lie.');
  say('lines-lede', live
    ? `You will say them out loud, one at a time. No typing${mic ? ': the house writes down what it hears' : ''}. Nobody tells it which one is the lie. Put the lie anywhere, and pick one that could be true.`
    : 'In a live round you say four things about yourself out loud. Here an invented performer does it, with simulated signals. You only watch.');
  $('lines').dataset.kind = live ? 'ideas' : 'demo';
  $('lines').innerHTML = live ? `<li>Stuck? Try ${STARTERS.map((t) => `“${esc(t)}”`).join(', ').replace(/, ([^,]*)$/, ' or $1')}.</li>`
    : DEMO_LINES.map((t) => `<li>${esc(t)}</li>`).join('');
  say('run-1', live ? `Sit still for about ${warm} seconds. The house finds your breathing and pulse.` : `The demo performer sits still for about ${warm} seconds.`);
  say('run-2', live ? 'Say them one at a time, when the card says Speak.' : 'The performer says them one at a time. You only watch.');
  say('run-3', live ? 'The house guesses. You click the real lie. Then one note, and a retake.' : 'The house guesses, the performer names the lie, then one note and a retake.');
  say('beat-ready', `ready ${secs(PLAN.readyMs)}`); say('beat-speak', `speak ${secs(PLAN.speakMs)}`); say('beat-hold', `hold ${secs(PLAN.afterMs)}`);
  say('lines-note', !live ? 'Demo mode: no camera or microphone is used, and nothing here is a real reading.'
    : on ? 'Same seat, same light.'
      : `Before you press: sit back so the camera sees your head and shoulders, and put a light in front of you. The camera${mic ? ' and microphone turn' : ' turns'} on when you press the button.`);
}
/**
 * Developer check only (SF_HIDDEN=1 SF_PREVIEW=1), at the end of the automatic demo run: the screens a live player sees,
 * drawn without a camera so their layout can be checked. The pictures are named dev-live-* and are never for publishing.
 */
async function previewLive() {
  const snap = async (name) => { await sleep(1700); await shot(name); }; // let fades finish first
  await stopSource();
  S.cfg.autoplay = false; S.cfg.voice = true; // nothing clicks by itself from here on; wording as with a microphone
  paintScript('live'); $('btn-lines').textContent = startLabel('live'); go('lines');
  await snap('dev-live-brief');
  S.source = { now: () => performance.now(), stop: async () => {} };
  S.voice = true; setMode('live'); $('bar-mid').textContent = 'Warm-up'; go('stage'); setMarks('');
  const W = { clock: 'wait', t0: performance.now(), gaveUp: false };
  const pose = async (name, status, dark, seen, clock, bar) => {
    resetSight(); S.sight.dark = dark; S.live.seen = new Set(seen); S.breathAt = 0; S.warm = true;
    onStatus(status);
    if (S.sight.badSince) S.sight.badSince -= 5000; // old enough to count
    W.clock = clock; W.ranAt = performance.now();
    if (dark) document.body.dataset.fill = 'on'; else delete document.body.dataset.fill;
    lamps(); coach(W); paintHint(); $('timer-fill').style.transform = `scaleX(${bar})`;
    await snap(name);
  };
  await pose('dev-live-warmup-dark', { state: 'running', ok: false, code: 7, issue: 'chest', hint: '' }, true, ['face'], 'wait', 0);
  await pose('dev-live-warmup-close', { state: 'running', ok: false, code: 13, issue: 'close', hint: '' }, false, ['face'], 'wait', 0);
  await pose('dev-live-warmup-good', { state: 'running', ok: true, code: 0, issue: '', hint: '' }, false, ['face', 'breath', 'pulseTrace'], 'run', 0.4);
  // run every other state of the coach once, without a picture: a slip in a rarely seen state must show up here, not in front of a player
  const texts = new Set();
  for (const is of [...Object.keys(FRAMING), '']) for (const dark of [false, true]) for (const clock of ['wait', 'run', 'pulse']) for (const late of [false, true]) {
    resetSight(); S.sight.dark = dark; S.live.seen = new Set(late ? ['face', 'breath', 'pulseTrace', 'pulse', 'voice'] : []); S.breathAt = late ? performance.now() : 0;
    onStatus({ state: 'running', ok: !is, code: is ? 1 : 0, issue: is, hint: '' });
    if (S.sight.badSince) S.sight.badSince -= 5000;
    W.clock = clock; W.ranAt = performance.now(); W.t0 = performance.now() - (late ? 30000 : 0); W.gaveUp = late && clock !== 'wait' && !is;
    if (W.gaveUp) S.live.seen.delete('breath');
    lamps(); coach(W); paintHint();
    texts.add(`${$('script-no').textContent} | ${$('script-text').textContent} | ${$('phase').textContent} | ${$('script-note').textContent} | ${$('hint').textContent}`);
  }
  console.log(`[dev] coach: ${texts.size} different screens, no error`);
  if (S.cfg.shots) console.log(`[dev] coach texts:\n${[...texts].join('\n')}`);
  // the light check on a made-up picture (a grey canvas played as the camera): a dark one must read dark, a bright one must not
  {
    const c = document.createElement('canvas'); c.width = 640; c.height = 480;
    const g = c.getContext('2d'); let grey = 40;
    const paint = setInterval(() => { g.fillStyle = `rgb(${grey} ${grey} ${grey})`; g.fillRect(0, 0, 640, 480); g.fillRect(Math.random() * 4, 0, 1, 1); }, 50);
    const stream = c.captureStream(20); $('preview').srcObject = stream;
    const read = async (value, times) => { grey = value; await sleep(700); for (let k = 0; k < times; k++) { sampleLight(); await sleep(150); } return `${Math.round(S.sight.light ?? -1)} of 255 ${S.sight.dark ? 'dark' : 'not dark'}`; };
    resetSight();
    const low = await read(40, 3), high = await read(170, 4);
    clearInterval(paint); stream.getTracks().forEach((t) => t.stop()); $('preview').srcObject = null;
    console.log(`[dev] light check: grey 40 reads ${low}; grey 170 reads ${high}`);
  }
  W.t0 = performance.now(); W.gaveUp = false;
  await pose('dev-live-warmup-dim', { state: 'running', ok: true, code: 0, issue: '', hint: '' }, true, ['face'], 'wait', 0);
  delete document.body.dataset.fill; resetSight(); onStatus({ state: 'running', ok: true, code: 0, issue: '', hint: '' }); S.live.seen = new Set(['face', 'breath', 'pulseTrace']);
  S.warm = false; guide('');
  // a retake card: the fix leads, the spoken line is never printed
  setCard({ no: 'Retake 1 · line 3', text: 'Let your shoulders drop before the first word.', phase: 'Speak', note: 'Say line 3 again, same words.', phaseKey: 'speak' });
  $('timer-fill').style.transform = 'scaleX(.55)'; $('bar-mid').textContent = 'Retake 1 · line 3'; paintHint();
  document.body.dataset.fill = 'on'; // from here on with the footlights up, as in a dark room: they stay on for every screen until the camera goes off
  await snap('dev-live-retake');
  // the reveal at the moment it asks, with the lines shown as what was heard
  const lineup = $('lineup');
  lineup.dataset.spoken = 'true'; lineup.dataset.stage = 'ask';
  [...lineup.children].forEach((c, i) => { delete c.dataset.lie; paintLabel(i); });
  $('bar-mid').textContent = 'The reveal'; $('reveal-eyebrow').textContent = 'Leaning';
  $('reveal-head').textContent = `The house says: line ${S.analysis.guess + 1}`;
  $('reveal-sub').innerHTML = `That line differed most from your others, <b>but not by much</b>.${askHtml()}`;
  $('reveal-actions').hidden = true; go('reveal');
  await snap('dev-live-ask');
  // the player names another card than the house did
  const other = (S.analysis.guess + 2) % 4;
  lineup.dataset.stage = 'done'; lineup.children[other].dataset.lie = 'true';
  $('reveal-eyebrow').textContent = 'Fooled'; $('reveal-head').textContent = 'You fooled the house.';
  $('reveal-sub').innerHTML = `It picked line ${S.analysis.guess + 1}, a truth. The notes show what your real lie still leaked, if anything.`;
  $('reveal-actions').innerHTML = '<button class="cta">See the director\'s notes</button>'; $('reveal-actions').hidden = false;
  await snap('dev-live-fooled');
  $('notes-heard').textContent = `The house heard: “${S.lines[S.lie]}”`; $('bar-mid').textContent = "Director's notes"; go('notes');
  await snap('dev-live-notes');
  paintScript('live'); $('btn-lines').textContent = 'Curtain up'; go('lines');
  await snap('dev-live-brief-next');
  delete document.body.dataset.fill; S.source = null; setMode('none');
}
const startLabel = (mode) => (mode !== 'live' ? 'Curtain up' : S.cfg.voice ? 'Turn on camera and microphone' : 'Turn on camera and start');
/** After consent: think of four lines. The camera and microphone are still OFF here; they turn on with the button on that screen. */
async function begin(mode) {
  S.pending = mode;
  $('btn-lines').textContent = startLabel(mode);
  paintScript(mode);
  S.demoLie = Math.floor(Math.random() * 4);
  go('lines');
}
/** Get the local speech model ready. The round goes on without it if this fails. */
async function loadVoice() {
  $('btn-lines').textContent = S.cfg.modelReady ? 'Loading the voice model…' : 'Getting the voice model, 76 MB, one time…';
  try { S.voiceLoaded = (await window.stage.sttLoad()).ok; } catch { S.voiceLoaded = false; }
  if (S.voiceLoaded) S.cfg.modelReady = true;
  else toast('Voice transcript is off. Your cards will show line numbers instead of your words. To fix it, close the game and run: npm run voice-model', 9000);
}

function wire() {
  $('btn-enter').onclick = () => go('consent');
  $('chk-agree').onchange = () => { $('btn-live').disabled = !($('chk-agree').checked && S.cfg.hasKey); };
  $('btn-live').onclick = () => begin('live');
  $('btn-demo').onclick = () => begin('demo');
  $('btn-lines').onclick = async () => {
    if (!S.source) { // first round of the session: this is the moment the camera and microphone turn on
      $('btn-lines').disabled = true;
      try {
        if (S.pending === 'live' && S.cfg.voice && !S.cfg.autoplay) await loadVoice(); // never in demo or autoplay
        $('btn-lines').textContent = S.pending === 'live' ? 'Starting…' : startLabel(S.pending);
        await startSource(S.pending);
      } catch (e) {
        await stopSource();
        toast(S.pending === 'live' ? `Could not start the camera: ${e.message || e}. Check that a camera is connected and not used by another app.` : String(e), 10000);
        return;
      } finally { $('btn-lines').disabled = false; $('btn-lines').textContent = startLabel(S.pending); }
    }
    playRound();
  };
  $('btn-retake').onclick = retake;
  $('btn-new').onclick = newRound;
  $('btn-forget').onclick = () => endSession(S.mode === 'live' ? `Round erased. ${devicesOff()}.` : 'Round erased.');
  $('btn-end').onclick = () => endSession(S.mode === 'live' ? `Session ended. ${devicesOff()}, readings erased.` : 'Session ended.');
  $('sel-cam').onchange = async () => {
    S.deviceId = $('sel-cam').value;
    try { await startSource('live'); playRound(); } catch (e) { toast(`Could not switch camera: ${e.message || e}`); }
  };
  $('howto-body').innerHTML = `<dl>${PRINCIPLES.map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join('')}</dl>
    <h3>What this app does not read</h3><dl>${NOT_MEASURED.map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join('')}</dl>`;
}

async function main() {
  wire();
  S.cfg = await window.stage.config();
  if (S.cfg.camHeight === 720) S.camHeight = 720;
  if (!S.cfg.hasKey) {
    $('consent-note').textContent = 'Live mode is off: no PRESAGE_API_KEY found in the .env file. Demo mode uses no camera and no microphone: it plays an invented performer with simulated signals.';
  }
  requestAnimationFrame(draw);
  if (S.cfg.autoplay) { // developer self-run of the demo, used for automated screenshots
    await shot('1-title'); go('consent'); await shot('2-consent');
    if (S.cfg.autoplay === 'live') { $('chk-agree').checked = true; await begin('live'); }
    else await begin('demo');
    await shot('2b-lines'); $('btn-lines').click();
  }
}
main();
