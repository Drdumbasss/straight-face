// scripts/accuracy.mjs — how often is the guess right on SIMULATED performers?
import { PLAN, Recorder, analyzeRound, coachLie } from '../src/core/round.js';
import { simulateRound } from '../src/core/sim.js';
import { guessLie } from '../src/core/analyze.js';
const N = Number(process.argv[2] || 400);
/** Everything is measured on the SDK-type signals alone; `accuracyWithVoice` is the same rounds with the invented voice numbers added. */
export function run(skill, n = N, seed0 = 1000) {
  let right = 0, rightVoice = 0, clearN = 0, clearRight = 0, lieB = 0, truthB = 0, tells = 0;
  for (let i = 0; i < n; i++) {
    const { recorder, lieIndex, voice } = simulateRound({ seed: seed0 + i, skill, plan: PLAN, Recorder });
    const a = analyzeRound(recorder);
    if (a.guess === lieIndex) right++;
    if (guessLie(a.features.map((f, j) => ({ ...f, ...voice[j] }))).guess === lieIndex) rightVoice++;
    if (a.confidence === 'clear') { clearN++; if (a.guess === lieIndex) clearRight++; }
    lieB += a.scores[lieIndex];
    truthB += a.scores.filter((_, j) => j !== lieIndex).reduce((s, x) => s + x, 0) / 3;
    tells += coachLie(a.features, lieIndex).tells.length;
  }
  return { skill, rounds: n, accuracy: right / n, accuracyWithVoice: rightVoice / n, clearShare: clearN / n, clearAccuracy: clearN ? clearRight / clearN : null,
    lieBelievability: lieB / n, truthBelievability: truthB / n, tellsShown: tells / n };
}
if (process.argv[1].endsWith('accuracy.mjs')) {
  for (const s of ['obvious', 'normal', 'pro']) {
    const r = run(s);
    console.log(`${s.padEnd(8)} right ${(r.accuracy * 100).toFixed(0)}%  (chance 25%)  | "clear" calls ${(r.clearShare * 100).toFixed(0)}% of rounds, right ${(r.clearAccuracy * 100).toFixed(0)}% | believability lie ${r.lieBelievability.toFixed(0)} vs truths ${r.truthBelievability.toFixed(0)} | tells shown ${r.tellsShown.toFixed(1)} | with voice added: right ${(r.accuracyWithVoice * 100).toFixed(0)}%`);
  }
}
