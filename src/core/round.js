// src/core/round.js
// Timings of a round, the event recorder, and the analysis of a finished round.
// Pure logic: the same code runs in the app and in the tests.

import { extractFeatures, breathScale } from './features.js';
import { guessLie, scoreLie, believability } from './analyze.js';
import { describeTells, pickFix } from './tells.js';

/**
 * Why these lengths: the SDK's pulse number is a 12-second average and the breathing line
 * needs a few seconds to settle, so a statement gets a 12 s speaking window (not 5 s), plus
 * 4 s of quiet afterwards, because the moment AFTER a hard line is where relief shows.
 */
export const PLAN = {
  warmupMs: 20000,  // "slate": sit, breathe, let the signals lock on
  readyMs: 3000,    // card is up, player gets ready
  speakMs: 12000,   // speaking window
  afterMs: 4000,    // hold the look
  statements: 4,
};

export class Recorder {
  constructor() { this.events = []; this.windows = []; this.retakes = []; }
  add(ev) { this.events.push(ev); }
  /** Mark a statement window. `cue` is source-clock ms at the "speak" cue. */
  mark(index, cue, plan = PLAN) {
    this.windows[index] = { cue, speakEnd: cue + plan.speakMs, end: cue + plan.speakMs + plan.afterMs };
  }
  markRetake(cue, plan = PLAN) {
    this.retakes.push({ cue, speakEnd: cue + plan.speakMs, end: cue + plan.speakMs + plan.afterMs });
  }
  /** Feature sets for the four statements. */
  features() {
    const ctx = { breathScale: breathScale(this.events) };
    return this.windows.map((w) => extractFeatures(this.events, w, ctx));
  }
  retakeFeatures(i = this.retakes.length - 1) {
    return extractFeatures(this.events, this.retakes[i], { breathScale: breathScale(this.events) });
  }
  /** Drop raw events older than `beforeT` that are not inside a kept window (keeps memory flat). */
  get durationMs() { return this.events.length ? this.events.at(-1).t - this.events[0].t : 0; }
}

/** How many kinds of live signal actually arrived (shown in the UI and used to refuse empty rounds). */
export function signalCoverage(events) {
  const kinds = new Set(events.map((e) => e.kind));
  return {
    breath: kinds.has('breath'), pulse: kinds.has('pulse'), blink: kinds.has('blink'),
    talk: kinds.has('talk'), face: kinds.has('face'), expr: kinds.has('expr'),
    count: ['breath', 'pulse', 'blink', 'talk', 'face'].filter((k) => kinds.has(k)).length,
  };
}

/**
 * The app's guess, before the player says which one was the lie.
 * `extra` = more features per statement that do not come from recorded signal events (the voice numbers). Gaps are fine.
 * `badShare` = per statement, the share of the take during which the camera could not read the player properly.
 */
export function analyzeRound(recorder, extra = [], badShare = []) {
  const features = recorder.features().map((f, i) => ({ ...f, ...extra[i] }));
  const g = guessLie(features, badShare);
  return { features, ...g, scores: g.results.map((r) => believability(r.score)) };
}

/** After the player reveals the lie: their tells, one fix, and a believability score. */
export function coachLie(features, lieIndex, attempt = 0) {
  const truths = features.filter((_, i) => i !== lieIndex);
  const scored = scoreLie(features[lieIndex], truths);
  const tells = describeTells(scored, 3);
  return { ...scored, tells, coach: pickFix(tells, attempt) };
}

/** Compare a retake of the lie with the same truths, tell by tell. */
export function coachRetake(features, lieIndex, retakeFeatures, previous, attempt = 1) {
  const truths = features.filter((_, i) => i !== lieIndex);
  const scored = scoreLie(retakeFeatures, truths);
  const tells = describeTells(scored, 3);
  const changes = previous.tells.map((t) => {
    const now = scored.deviations.find((d) => d.key === t.key);
    const zNow = now ? now.z : 0;
    return {
      key: t.key, name: t.name, axis: t.axis, fmt: t.fmt, unit: t.unit, baseline: t.baseline, refs: t.refs,
      before: t.value, after: now ? now.value : null, zBefore: t.z, zAfter: zNow,
      // no reading on this take (microphone or signal lost) is not the same as a tell that went away
      verdict: !now ? 'lost' : Math.abs(zNow) < 1.2 ? 'gone' : Math.abs(zNow) < Math.abs(t.z) - 0.6 ? 'smaller' : Math.abs(zNow) > Math.abs(t.z) + 0.6 ? 'bigger' : 'same',
    };
  });
  // a retake's next fix: the strongest tell that is still there, rotating the advice
  return { ...scored, tells, changes, coach: pickFix(tells, attempt), delta: scored.believability - previous.believability };
}
