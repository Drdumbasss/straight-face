// src/core/analyze.js
// The guess. The player gives four statements. People tell their truths one way, and a lie can break
// from that in many ways: slower or faster, stiller or busier, a held smile or a dropped one. So for
// each statement we ask: "where does this one CLEARLY break from the player's other three, in either
// direction?" Small wobbles count as nothing. The statement with the clearest breaks is the guess.
// Nothing here knows what is true: it only finds the odd one out, which is why the app calls itself
// a coach, not a lie detector.

import { stats } from './features.js';

/**
 * One row per feature.
 *  floor  = smallest difference worth noticing (also stands in for spread when three takes agree by luck)
 *  rel    = the same idea as a share of the player's own level (a 3-beat change means less at 95 bpm than at 60)
 *  weight = how much we trust this signal as a sign of a hard line
 *  group  = body area; changes in several areas at once ("a cluster") count extra
 * 'delivery' is timing, from the SDK's talking yes/no signal. 'voice' is sound, from the microphone (core/voice.js).
 *
 * Weights, after the first evening of real rounds (two players, seven rounds, so still a guess):
 * what you say changes how long you talk and how you breathe while talking, lie or not, so those
 * numbers (talkTime, breathRate, breathDepth, blinkRate over a short line) are low. The start of a
 * line and the moment after it do not depend on the words, and that is where the real lies showed
 * (a held smile, a fast or slow start, a relief breath, a thinking pause), so those are high.
 */
export const FEATURES = [
  { key: 'holdSec',     group: 'breath', weight: 1.0, floor: 0.5,  rel: 0.25 },
  { key: 'breathDepth', group: 'breath', weight: 0.4, floor: 0.12, rel: 0.1 },
  { key: 'breathRate',  group: 'breath', weight: 0.3, floor: 3,    rel: 0.15 },
  { key: 'afterSigh',   group: 'breath', weight: 0.9, floor: 0.15, rel: 0.15 },
  { key: 'pulse',       group: 'pulse',  weight: 0.7, floor: 2.5,  rel: 0.03 },
  { key: 'blinkRate',   group: 'eyes',   weight: 0.6, floor: 5,    rel: 0.2 },
  { key: 'blinkAfter',  group: 'eyes',   weight: 0.8, floor: 14,   rel: 0.3 },
  { key: 'stareSec',    group: 'eyes',   weight: 0.3, floor: 2.5,  rel: 0.3 },
  { key: 'startDelay',  group: 'delivery', weight: 1.0, floor: 0.3,  rel: 0.2 },
  { key: 'talkTime',    group: 'delivery', weight: 0.4, floor: 1.0,  rel: 0.1 },
  { key: 'pauseSec',    group: 'delivery', weight: 0.9, floor: 0.35, rel: 0.2 },
  { key: 'voicePitch',    group: 'voice', weight: 0.6, floor: 6,   rel: 0.04 },
  { key: 'voicePitchVar', group: 'voice', weight: 0.6, floor: 0.5, rel: 0 },
  { key: 'voiceLoud',     group: 'voice', weight: 0.6, floor: 2,   rel: 0 },
  { key: 'headMove',    group: 'head',   weight: 0.9, floor: 1.2,  rel: 0.15 },
  { key: 'browMove',    group: 'face',   weight: 0.7, floor: 1.0,  rel: 0.2 },
  { key: 'smileDrop',   group: 'face',   weight: 1.0, floor: 1.5,  rel: 0 },
  { key: 'lipHeight',   group: 'face',   weight: 0.8, floor: 0.8,  rel: 0.06 },
  { key: 'neutral',     group: 'face',   weight: 0.3, floor: 12,   rel: 0.2 },
  { key: 'tense',       group: 'face',   weight: 0.3, floor: 12,   rel: 0.2 },
];
const Z_CAP = 3;          // one wild signal can never decide the guess alone
const FLAG_Z = 1.5;       // "clearly different from your other takes"
const WOBBLE = 1;         // a difference inside the player's normal spread is not a break: it counts as nothing
const SCALE = 4;          // keeps the score in a readable range (a line with two or three clear breaks lands near 1)
const CLUSTER_BONUS = 0.12;
const MAX_NOISE = 3;
/** Share of a take during which the SDK reported a framing problem, above which the line counts as badly read. */
export const SHAKY_SHARE = 0.35;
// how sure the app may sound: the top line must stand out by itself AND stand clear of the runner-up
const CLEAR = { score: 1.5, gap: 1.1 };
const LEANING = { score: 1.1, gap: 0.6 };

const finite = (v) => v != null && Number.isFinite(v);

/**
 * How unsteady this player's lines are as a whole, compared with what the floors assume (1 = as assumed).
 * Real lines differ more than tidy ones: different words, a shift in the chair, a camera that hunts.
 * Three takes are too few to learn a spread from, so when the whole round is unsteady every spread is
 * widened by this factor. Without it, three takes that agree by luck make the fourth look like a break.
 * The middle value over all features is used, so the few numbers a lie moves do not change it.
 */
export function roundNoise(statements) {
  const ratios = [];
  for (const spec of FEATURES) {
    const v = statements.map((s) => s?.[spec.key]).filter(finite);
    if (v.length < 3) continue;
    const base = Math.max(spec.floor, spec.rel * Math.abs(stats.mean(v)));
    ratios.push(stats.sd(v) / base);
  }
  if (ratios.length < 4) return 1;
  return Math.max(1, Math.min(MAX_NOISE, stats.median(ratios) / 0.89)); // 0.89: the middle spread of four takes reads a little low
}

/**
 * Compare one statement with a set of reference statements (the player's own baseline).
 * @param {number} [noise]  round-wide unsteadiness from roundNoise(); worked out from these statements when left out
 * @returns {{score:number, deviations:Array, groups:string[]}}
 */
export function compare(target, references, noise = roundNoise([target, ...references])) {
  const deviations = [];
  let sum = 0, wsum = 0;
  for (const spec of FEATURES) {
    const x = target[spec.key];
    const ref = references.map((r) => r[spec.key]).filter(finite);
    if (!finite(x) || ref.length < 2) continue;
    const m = stats.mean(ref);
    const spread = Math.max(stats.sd(ref), noise * Math.max(spec.floor, spec.rel * Math.abs(m)));
    const z = (x - m) / spread;
    const capped = Math.max(-Z_CAP, Math.min(Z_CAP, z));
    // either direction counts the same: a lie can be slower or faster, stiller or busier
    sum += spec.weight * Math.max(0, Math.abs(capped) - WOBBLE);
    wsum += spec.weight;
    deviations.push({ key: spec.key, group: spec.group, weight: spec.weight, value: x, baseline: m, refs: ref, z: capped,
      strength: spec.weight * Math.abs(capped) });
  }
  const flagged = deviations.filter((d) => Math.abs(d.z) >= FLAG_Z);
  const groups = [...new Set(flagged.map((d) => d.group))];
  const base = wsum > 0 ? SCALE * sum / wsum : 0;
  const score = base + CLUSTER_BONUS * Math.max(0, groups.length - 1);
  deviations.sort((a, b) => b.strength - a.strength);
  return { score, deviations, groups, used: deviations.length, noise };
}

/**
 * Guess which of the statements is the odd one out.
 * @param {Array<Record<string, number|null>>} statements  feature sets, one per statement
 * @param {Array<number>} [badShare]  per statement, the share of the take during which the camera could not read
 *   the player properly (moved, left the frame). Such a line can stand out for that reason alone, so it is never "called".
 */
export function guessLie(statements, badShare = []) {
  const noise = roundNoise(statements);
  const results = statements.map((s, i) => compare(s, statements.filter((_, j) => j !== i), noise));
  const order = results.map((r, i) => i).sort((a, b) => results[b].score - results[a].score);
  const top = results[order[0]].score, second = results[order[1]]?.score ?? 0;
  const gap = top - second;
  const margin = top > 0 ? gap / top : 0;
  const shaky = statements.map((_, i) => (badShare[i] ?? 0) > SHAKY_SHARE);
  const shakyGuess = shaky[order[0]];
  // how sure the app sounds; honest wording is chosen from this in the UI
  let confidence = top >= CLEAR.score && gap >= CLEAR.gap ? 'clear' : top >= LEANING.score && gap >= LEANING.gap ? 'leaning' : 'coinflip';
  if (shakyGuess) confidence = 'coinflip';
  return { guess: order[0], order, margin, gap, confidence, results, noise, shaky, shakyGuess };
}

/**
 * Believability of one statement = how well it blends in with the truths. 100 = indistinguishable.
 * Tuned on simulated rounds so a typical truth lands around 85-95 and an obvious lie under 40.
 */
export function believability(score) {
  const b = 100 - 45 * Math.max(0, score - 0.15);
  return Math.round(Math.max(3, Math.min(99, b)));
}

/** Score a (re)take of the lie against the truths. */
export function scoreLie(lieFeatures, truthFeatures) {
  const c = compare(lieFeatures, truthFeatures);
  return { ...c, believability: believability(c.score) };
}
