// The guess: find the statement that differs from the player's other three.
import test from 'node:test';
import assert from 'node:assert/strict';
import { guessLie, compare, believability, scoreLie, roundNoise } from '../src/core/analyze.js';
import { describeTells, pickFix, TELLS } from '../src/core/tells.js';
import { FEATURES } from '../src/core/analyze.js';

const truth = (o = {}) => ({ holdSec: 0.8, breathDepth: 0.9, breathRate: 14, afterSigh: 1, pulse: 70, blinkRate: 18, blinkAfter: 20,
  stareSec: 5, startDelay: 0.7, talkTime: 9, pauseSec: 0.4, headMove: 30, browMove: 3, smileDrop: 0.3, lipHeight: 13, neutral: 35, tense: 6, ...o });

test('picks the statement that differs from the other three', () => {
  const s = [truth(), truth({ pulse: 71 }), truth({ holdSec: 2.9, pulse: 80, blinkRate: 6, startDelay: 1.9 }), truth({ talkTime: 9.4 })];
  const g = guessLie(s);
  assert.equal(g.guess, 2);
  assert.equal(g.confidence, 'clear');
});

test('four near-identical statements are called a coin flip, not a confident guess', () => {
  const g = guessLie([truth(), truth({ pulse: 70.5 }), truth({ blinkRate: 19 }), truth({ talkTime: 9.2 })]);
  assert.equal(g.confidence, 'coinflip');
});

test('one wild reading cannot beat a cluster of moderate ones', () => {
  const wild = truth({ pulse: 140 });                                        // a single absurd number
  const cluster = truth({ holdSec: 2.4, blinkRate: 7, startDelay: 1.6, headMove: 14, pauseSec: 1.5 });
  const g = guessLie([truth(), wild, cluster, truth()]);
  assert.equal(g.guess, 2);
});

test('missing signals are skipped, not treated as zero', () => {
  const noPulse = (o) => ({ ...truth(o), pulse: null, breathRate: null });
  const g = guessLie([noPulse(), noPulse(), noPulse({ startDelay: 2.2, talkTime: 5 }), noPulse()]);
  assert.equal(g.guess, 2);
  assert.ok(g.results[0].deviations.every((d) => d.key !== 'pulse'));
});

test('believability falls as the lie stands out more, and stays within 3..99', () => {
  const truths = [truth(), truth({ pulse: 71 }), truth({ blinkRate: 17 })];
  const mild = scoreLie(truth({ startDelay: 1.2 }), truths).believability;
  const loud = scoreLie(truth({ startDelay: 2.4, holdSec: 3, pulse: 84, blinkRate: 5, headMove: 10 }), truths).believability;
  assert.ok(mild > loud, `${mild} > ${loud}`);
  assert.ok(believability(0) === 99 && believability(50) === 3);
});

test('tells are written as concrete sentences with the player\'s own baseline', () => {
  const truths = [truth(), truth(), truth()];
  const c = compare(truth({ holdSec: 2.9, pulse: 79 }), truths);
  const tells = describeTells(c, 3);
  const hold = tells.find((t) => t.key === 'holdSec');
  assert.equal(hold.what, 'You held your breath for 2.9 s.');
  assert.equal(hold.base, 'Your other takes: 0.8 s.');
  assert.match(tells.find((t) => t.key === 'pulse').what, /rose by 9, to 79/);
});

test('one fix at a time, and a retake gets a different fix', () => {
  const tells = describeTells(compare(truth({ holdSec: 2.9 }), [truth(), truth(), truth()]));
  const a = pickFix(tells, 0), b = pickFix(tells, 1);
  assert.equal(typeof a.fix, 'string');
  assert.notEqual(a.fix, b.fix);
  assert.equal(pickFix([], 0), null);
});

const VOICE = { voicePitch: 120, voicePitchVar: 2.4, voiceLoud: -28 };

test('a line that differs only in the voice is picked, and the voice tell is described', () => {
  const s = [truth(VOICE), truth({ ...VOICE, voicePitch: 122 }), truth({ ...VOICE, voicePitch: 119 }), truth({ voicePitch: 142, voicePitchVar: 1.1, voiceLoud: -23 })];
  const g = guessLie(s);
  assert.equal(g.guess, 3);
  assert.deepEqual(g.results[3].groups, ['voice']);
  const tells = describeTells(g.results[3], 3);
  assert.deepEqual(new Set(tells.map((t) => t.group)), new Set(['voice']));
  const pitch = tells.find((t) => t.key === 'voicePitch');
  assert.equal(pitch.what, 'Your voice sat 22 Hz higher on this line than on your truths.');
  assert.equal(pitch.base, 'Your other takes: about 120 Hz.');
});

test('voice and delivery timing are separate areas, so together they count as a cluster', () => {
  const c = compare(truth({ ...VOICE, voicePitch: 145, startDelay: 2.5 }), [truth(VOICE), truth(VOICE), truth(VOICE)]);
  assert.deepEqual([...c.groups].sort(), ['delivery', 'voice']);
});

test('without a microphone the score is exactly what it was', () => {
  const none = { voicePitch: null, voicePitchVar: null, voiceLoud: null };
  const lines = [{}, { pulse: 73 }, { holdSec: 2 }, { talkTime: 7 }];
  assert.deepEqual(guessLie(lines.map((o) => truth({ ...o, ...none }))), guessLie(lines.map((o) => truth(o))));
});

test('every measured feature has coaching content, each tell has three fixes', () => {
  for (const f of FEATURES) {
    const def = TELLS[f.key];
    assert.ok(def, `no tell text for ${f.key}`);
    assert.ok(def.up || def.down);
    for (const side of [def.up, def.down]) if (side) { assert.equal(side.fixes.length, 3); assert.equal(typeof side.what(1, 2), 'string'); }
  }
});

test('the wording never claims to detect lies or diagnose', () => {
  const text = JSON.stringify(TELLS, (k, v) => (typeof v === 'function' ? v(2, 1) : v)).toLowerCase();
  for (const banned of ['you are lying', 'you lied', 'lie detect', 'diagnos', 'anxiety disorder', 'medical']) assert.ok(!text.includes(banned), banned);
});

// ---- the rule after the first real rounds: truths are told one way, a lie can break from them in many ways
test('a difference inside the normal wobble counts as nothing', () => {
  const c = compare(truth({ startDelay: 0.9, pulse: 71.5, talkTime: 9.6 }), [truth(), truth(), truth()]);
  assert.equal(c.score, 0);
});

test('either direction counts the same: stiller or busier, slower or faster', () => {
  const truths = [truth(), truth(), truth()];
  const busier = compare(truth({ headMove: 42 }), truths), stiller = compare(truth({ headMove: 18 }), truths);
  assert.ok(busier.score > 0.1);
  assert.ok(Math.abs(busier.score - stiller.score) < 1e-9);
  assert.equal(busier.deviations[0].z, -stiller.deviations[0].z);
});

test('a line the camera read badly is never called, however much it stands out', () => {
  const s = [truth(), truth({ pulse: 71 }), truth({ holdSec: 2.9, pulse: 80, blinkRate: 6, startDelay: 1.9 }), truth({ talkTime: 9.4 })];
  assert.equal(guessLie(s).confidence, 'clear');
  const g = guessLie(s, [0, 0, 0.6, 0]);
  assert.equal(g.guess, 2);
  assert.equal(g.confidence, 'coinflip');
  assert.equal(g.shakyGuess, true);
  assert.equal(guessLie(s, [0.6, 0, 0.1, 0]).confidence, 'clear'); // only the guessed line matters
});

test('an unsteady round widens every spread, so luck is not read as a break', () => {
  const calm = [truth(), truth(), truth(), truth({ startDelay: 1.6 })];
  assert.equal(roundNoise(calm), 1);
  // every number wobbles a lot from line to line (different words, shifting in the chair)
  const wobble = [1, -1, 0.4, -0.6].map((k) => truth({ holdSec: 0.8 + 0.9 * k, breathDepth: 0.9 + 0.3 * k, breathRate: 14 - 6 * k, afterSigh: 1 + 0.4 * k,
    pulse: 70 + 6 * k, blinkRate: 18 - 11 * k, blinkAfter: 20 + 30 * k, stareSec: 5 + 4 * k, talkTime: 9 - 2.5 * k, pauseSec: 0.4 + 0.3 * Math.abs(k),
    headMove: 30 + 10 * k, browMove: 3 - 2 * k, lipHeight: 13 + 2 * k }));
  assert.ok(roundNoise(wobble) > 1.5, String(roundNoise(wobble)));
  const refs = [truth(), truth(), truth()];
  assert.ok(compare(truth({ startDelay: 1.6 }), refs, 2).score < compare(truth({ startDelay: 1.6 }), refs, 1).score);
});
