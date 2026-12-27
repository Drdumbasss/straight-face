// src/signals/emitter.js — tiny event emitter shared by both signal sources.
export class Emitter {
  #h = {};
  on(name, fn) { (this.#h[name] ||= []).push(fn); return this; }
  off(name, fn) { this.#h[name] = (this.#h[name] || []).filter((f) => f !== fn); return this; }
  emit(name, ...a) { for (const f of this.#h[name] || []) f(...a); }
}

/**
 * THE ONE INTERFACE both sources implement. The game only ever talks to this.
 *
 *   source.kind                 'live' (Presage SmartSpectra, real camera) | 'demo' (simulated)
 *   await source.start()        begin producing signals
 *   await source.stop()         stop and release the camera
 *   source.now()                current time on the source clock, in ms (same clock as event.t)
 *   source.cue(c)               stage cue. The demo performer needs to know when "its" lie starts;
 *                               the live source ignores cues completely (it reads a real person).
 *                               The demo returns the take's invented voice features; live returns nothing,
 *                               because the real voice comes from the microphone (src/renderer/voice.js).
 *   source.on('event', ev)      one signal event, shapes listed in normalize.js
 *   source.on('status', s)      { state:'starting'|'running'|'stopped'|'error', ok:boolean, hint:string }
 *   source.on('stream', ms)     MediaStream for the on-screen preview (live only)
 *   source.on('error', e)       { code, message, retryable }
 */
