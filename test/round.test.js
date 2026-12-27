// Whole rounds on SIMULATED performers. These numbers say how the logic behaves on invented
// data with known tells. They say nothing about accuracy on real people: see README "Honest limits".
import test from 'node:test';
import assert from 'node:assert/strict';
import { PLAN, Recorder, analyzeRound, lieNotes, signalCoverage } from '../src/core/round.js';
import { simulateRound, createSim } from '../src/core/sim.js';
import { run } from '../scripts/accuracy.mjs';

test('simulated rounds are repeatable for a given seed', () => {
  const a = analyzeRound(simulateRound({ seed: 42, plan: PLAN, Recorder }).recorder);
  const b = analyzeRound(simulateRound({ seed: 42, plan: PLAN, Recorder }).recorder);
  assert.deepEqual(a.scores, b.scores);
});

test('the simulator sends every signal kind the real SDK sends', () => {
  const { recorder } = simulateRound({ seed: 7, plan: PLAN, Recorder });
  const c = signalCoverage(recorder.events);
  assert.deepEqual([c.breath, c.pulse, c.blink, c.talk, c.face, c.expr], [true, true, true, true, true, true]);
  // like the real SDK, the pulse number does not exist for the first ~10 s
  assert.ok(recorder.events.find((e) => e.kind === 'pulse').t >= 10000);
});

test('guess accuracy on simulated performers: obvious > normal > skilled, all reported honestly', () => {
  const obvious = run('obvious', 150), normal = run('normal', 300), pro = run('pro', 300);
  console.log(`  simulated accuracy (chance = 25%): obvious ${(obvious.accuracy * 100).toFixed(0)}%, normal ${(normal.accuracy * 100).toFixed(0)}%, skilled ${(pro.accuracy * 100).toFixed(0)}%`);
  console.log(`  when the app says "clear call" on normal performers it is right ${(normal.clearAccuracy * 100).toFixed(0)}% of the time (${(normal.clearShare * 100).toFixed(0)}% of rounds)`);
  console.log(`  same rounds with the invented voice numbers added: obvious ${(obvious.accuracyWithVoice * 100).toFixed(0)}%, normal ${(normal.accuracyWithVoice * 100).toFixed(0)}%, skilled ${(pro.accuracyWithVoice * 100).toFixed(0)}%`);
  // adding the voice must stay inside the same limits
  assert.ok(obvious.accuracyWithVoice >= 0.9);
  assert.ok(normal.accuracyWithVoice >= 0.6 && normal.accuracyWithVoice < 0.95);
  assert.ok(pro.accuracyWithVoice < normal.accuracyWithVoice);
  assert.ok(obvious.accuracy >= 0.9);
  assert.ok(normal.accuracy >= 0.6 && normal.accuracy < 0.95, 'normal performers must be beatable but not trivial');
  assert.ok(pro.accuracy < normal.accuracy, 'skilled liars must be harder');
  assert.ok(normal.clearAccuracy >= normal.accuracy, '"clear" calls must be at least as reliable as the average');
  assert.ok(normal.truthBelievability - normal.lieBelievability >= 12, 'lies must score lower than truths on average');
});

test('the notes for the revealed lie: at most three tells, and a score that matches the round', () => {
  let withTells = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const { recorder, lieIndex } = simulateRound({ seed: 3000 + seed, plan: PLAN, Recorder });
    const a = analyzeRound(recorder);
    const notes = lieNotes(a.features, lieIndex);
    assert.ok(notes.tells.length <= 3);
    assert.equal(notes.believability, a.scores[lieIndex]);
    for (const t of notes.tells) { assert.equal(typeof t.what, 'string'); assert.equal(typeof t.why, 'string'); assert.equal(t.refs.length, 3); }
    if (notes.tells.length) withTells++;
  }
  assert.ok(withTells >= 30, `${withTells} of 40 simulated lies showed a tell`);
});

test('the voice numbers reach the round, and the notes name a voice tell', () => {
  const { recorder, lieIndex } = simulateRound({ seed: 11, plan: PLAN, Recorder, lieIndex: 2 });
  const voice = [120, 122, 145, 119].map((voicePitch) => ({ voicePitch, voicePitchVar: 2.4, voiceLoud: -28 }));
  const a = analyzeRound(recorder, voice);
  assert.equal(a.features[2].voicePitch, 145);
  // keep only the voice, so the other simulated tells cannot push it off the list
  const only = a.features.map(({ voicePitch, voicePitchVar, voiceLoud }) => ({ voicePitch, voicePitchVar, voiceLoud }));
  assert.equal(lieNotes(only, lieIndex).tells[0].key, 'voicePitch');
});

test('a round with no signal at all does not crash and uses no features', () => {
  const rec = new Recorder();
  for (let i = 0; i < 4; i++) rec.mark(i, 10000 + i * 20000, PLAN);
  const a = analyzeRound(rec);
  assert.ok(a.results.every((r) => r.used === 0));
  assert.equal(signalCoverage(rec.events).count, 0);
});

test('the live stepper and the instant round produce the same kind of data', () => {
  const sim = createSim({ seed: 9, plan: PLAN });
  const ev = sim.advance(3000);
  assert.ok(ev.length > 200);
  assert.ok(ev.every((e) => typeof e.t === 'number' && typeof e.kind === 'string'));
});
