// src/signals/simulated.js — DEMO MODE source. Replays an invented performer in real time.
// Never used for a real reading; the UI shows a DEMO stamp whenever this source is active.
import { Emitter } from './emitter.js';
import { createSim } from '../core/sim.js';

export class SimulatedSource extends Emitter {
  kind = 'demo';
  #sim; #timer = null; #t0 = 0; #speed;
  constructor({ seed = Date.now() % 100000, skill = 'normal', plan, speed = 1 } = {}) {
    super();
    this.#sim = createSim({ seed, skill, plan });
    this.#speed = speed;
  }
  get persona() { return this.#sim.persona; }
  now() { return (performance.now() - this.#t0) * this.#speed; }
  async start() {
    this.#t0 = performance.now();
    this.emit('status', { state: 'running', ok: true, hint: 'Demo performer on stage (simulated signals)' });
    this.#timer = setInterval(() => {
      for (const ev of this.#sim.advance(this.now())) this.emit('event', ev);
    }, 33);
  }
  async stop() { clearInterval(this.#timer); this.#timer = null; this.emit('status', { state: 'stopped', ok: false, hint: '' }); }
  /** Returns the invented voice features of the take (the demo has no microphone). The live source returns nothing here. */
  cue(c) {
    // bring the sim exactly to "now" first so the cue lands on the right frame
    for (const ev of this.#sim.advance(this.now())) this.emit('event', ev);
    return this.#sim.cue(c);
  }
}
