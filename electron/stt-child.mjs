// electron/stt-child.mjs — the speech-to-text helper process (Electron utilityProcess, started by main.cjs).
// Loads Whisper base.en once and turns 16 kHz mono Float32 sound into text, all on this computer.
// The sound and the text are never written to disk and never logged.
// Switches (see README): STT_MODEL = another Whisper ONNX model, STT_THREADS = CPU threads (default 2).
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline, env } from '@huggingface/transformers';

env.cacheDir = process.env.STT_MODELS || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'models');
const MODEL = process.env.STT_MODEL || 'onnx-community/whisper-base.en';
const THREADS = Math.max(1, Number(process.env.STT_THREADS) || 2);

let ready = null; // promise of the loaded model
export function load() {
  ready ??= (async () => {
    const open = () => pipeline('automatic-speech-recognition', MODEL, { dtype: 'q8', session_options: { intraOpNumThreads: THREADS } });
    env.allowRemoteModels = false;               // normal case: the model is already in models/
    try { return await open(); } catch { /* not downloaded yet */ }
    env.allowRemoteModels = true;                // first run only: one download from huggingface.co
    return open();
  })().catch((e) => { ready = null; throw e; }); // a failed load can be tried again
  return ready;
}
export async function transcribe(f32) {
  const asr = await load();
  const t = performance.now();
  const r = await asr(f32);
  return { text: String(r.text || '').trim(), ms: Math.round(performance.now() - t) };
}

if (process.parentPort) {
  // give way to the camera, which must keep its frame rate
  try { os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* not allowed: carry on */ }
  process.parentPort.on('message', async ({ data }) => {
    const reply = (m) => process.parentPort.postMessage({ id: data.id, ...m });
    try {
      if (data.type === 'load') { const t = performance.now(); await load(); reply({ ms: Math.round(performance.now() - t) }); }
      else if (data.type === 'run') reply(await transcribe(new Float32Array(data.pcm)));
    } catch (e) { reply({ error: String(e?.message || e) }); }
  });
}
