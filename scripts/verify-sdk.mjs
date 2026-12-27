// scripts/verify-sdk.mjs
// Checks the real SmartSpectra SDK call path WITHOUT a webcam.
//
//   node scripts/verify-sdk.mjs                 -> list cameras + auth/readiness check
//   node scripts/verify-sdk.mjs --file clip.mp4 -> run a recorded face video through the SDK
//                                                 and print what signals arrive and how fast
//   add --dump out.json to save the normalised signal events (used as a test fixture)
//
// The API key is read from .env and is never printed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SmartSpectraSDK, ProcessingStatus, SmartSpectraErrorCode, ValidationCode,
  breathingMetrics, cardioMetrics, faceMetrics,
} from '@smartspectra/node-sdk';
import { decodeMetrics } from '@smartspectra/node-sdk/messages';
import { createNormalizer } from '../src/signals/normalize.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readKey() {
  const envPath = path.join(root, '.env');
  if (!fs.existsSync(envPath)) return null;
  const m = fs.readFileSync(envPath, 'utf8').match(/^[ \t\uFEFF]*PRESAGE_API_KEY[ \t]*=[ \t]*(\S.*?)[ \t]*$/m); // one line only: an empty key must not swallow the next line
  return m ? m[1].replace(/^["']|["']$/g, '') : null;
}

const nameOf = (obj, v) => Object.entries(obj).find(([, x]) => x === v)?.[0] ?? String(v);
const args = process.argv.slice(2);
const arg = (flag) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : null; };

const apiKey = readKey();
if (!apiKey) { console.error('No PRESAGE_API_KEY in .env. Copy .env.example to .env and paste your key after the = sign (see README).'); process.exit(1); }
console.log(`SDK version ${SmartSpectraSDK.version}; API key loaded from .env (${apiKey.length} characters, not shown)`);

try {
  const cams = SmartSpectraSDK.availableCameras();
  console.log(`Cameras the SDK can see: ${cams.length}`);
  for (const c of cams) console.log(`  - ${c.name ?? '(no name)'} [facing=${c.facing}]`);
} catch (e) { console.log('Camera discovery failed:', e.message); }

const requestedMetrics = [...breathingMetrics, ...cardioMetrics, ...faceMetrics];
const sdk = new SmartSpectraSDK({ apiKey, requestedMetrics, enableTelemetry: false });

const file = arg('--file');
if (!file) {
  try {
    const r = await sdk.checkDeviceReadiness();
    console.log(`Readiness check: verdict=${r.verdict}`);
    console.log(`  reason: ${r.reason}`);
  } catch (e) {
    console.log(`Readiness check threw: code=${nameOf(SmartSpectraErrorCode, e.code)} message=${e.message}`);
  }
  await sdk.destroy();
  process.exit(0);
}

// ---- recorded-video run ----
const norm = createNormalizer();
const events = [];
const counts = {};
const firstSeen = {};
let packets = 0;
let firstPacketWall = null;
const wall0 = Date.now();
const validation = {};

sdk.on('validationStatus', (code, ts, hint) => {
  const n = nameOf(ValidationCode, code);
  validation[n] = (validation[n] || 0) + 1;
  if (validation[n] === 1) console.log(`  validation: ${n} ${hint ? '- ' + hint : ''}`);
});
sdk.on('error', (code, message, retryable) => {
  console.error(`SDK error ${nameOf(SmartSpectraErrorCode, code)}: ${message} (retryable=${retryable})`);
});
sdk.on('metrics', (buf) => {
  packets++;
  if (firstPacketWall == null) firstPacketWall = Date.now() - wall0;
  const m = decodeMetrics(buf);
  for (const ev of norm.push(m)) {
    events.push(ev);
    counts[ev.kind] = (counts[ev.kind] || 0) + 1;
    if (firstSeen[ev.kind] == null) firstSeen[ev.kind] = ev.t;
  }
});
const settled = new Promise((resolve) => {
  let started = false;
  sdk.on('processingStatus', (s) => {
    console.log(`  status: ${nameOf(ProcessingStatus, s)}`);
    if (s === ProcessingStatus.kRunning) started = true;
    if (started && (s === ProcessingStatus.kIdle || s === ProcessingStatus.kError)) resolve();
    if (!started && s === ProcessingStatus.kError) resolve();
  });
});

const maxMs = Number(arg('--max-ms') || 0);
sdk.useFile(path.resolve(file), maxMs ? { maxDurationMs: maxMs } : {});
try { sdk.start(); } catch (e) {
  console.error(`start() threw: ${nameOf(SmartSpectraErrorCode, e.code)} ${e.message}`);
  await sdk.destroy(); process.exit(1);
}
await Promise.race([settled, new Promise((r) => setTimeout(r, 10 * 60 * 1000))]);
await sdk.destroy();

const span = events.length ? (events.at(-1).t - events[0].t) / 1000 : 0;
console.log(`\nPackets: ${packets}, first after ${firstPacketWall} ms wall time; signal time span ${span.toFixed(1)} s`);
console.log('kind            count   first at (s)   per second');
for (const k of Object.keys(counts).sort()) {
  const first = ((firstSeen[k] - events[0].t) / 1000).toFixed(1);
  console.log(`${k.padEnd(15)} ${String(counts[k]).padStart(5)}   ${first.padStart(8)}       ${(counts[k] / Math.max(span, 1)).toFixed(1)}`);
}
const last = (k) => events.filter((e) => e.kind === k).at(-1);
console.log('last pulse:', JSON.stringify(last('pulse')), '\nlast breathRate:', JSON.stringify(last('breathRate')),
  '\nlast hrv:', JSON.stringify(last('hrv')), '\nlast expr:', JSON.stringify(last('expr')), '\nlast face:', JSON.stringify(last('face')));
const dump = arg('--dump');
if (dump) { fs.writeFileSync(path.resolve(dump), JSON.stringify(events)); console.log(`Saved ${events.length} events to ${dump}`); }
