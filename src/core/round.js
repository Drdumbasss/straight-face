// src/core/round.js
// Timings of a round, the event recorder, and the analysis of a finished round.
// Pure logic: the same code runs in the app and in the tests.

import { extractFeatures, breathScale } from './features.js';
import { guessLie, scoreLie, believability } from './analyze.js';
import { describeTells } from './tells.js';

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
  constructor() { this.events = []; this.windows = []; }
  add(ev) { this.events.push(ev); }
  /** Mark a statement window. `cue` is source-clock ms at the "speak" cue. */
  mark(index, cue, plan = PLAN) {
    this.windows[index] = { cue, speakEnd: cue + plan.speakMs, end: cue + plan.speakMs + plan.afterMs };
  }
  /** Feature sets for the four statements. */
  features() {
    const ctx = { breathScale: breathScale(this.events) };
    return this.windows.map((w) => extractFeatures(this.events, w, ctx));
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

/** After the player reveals the lie: what set that line apart from the truths (up to three tells) and its believability score. */
export function lieNotes(features, lieIndex) {
  const truths = features.filter((_, i) => i !== lieIndex);
  const scored = scoreLie(features[lieIndex], truths);
  return { ...scored, tells: describeTells(scored, 3) };
}
