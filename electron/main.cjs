// electron/main.cjs — Electron main process.
// 1. Opens the game window.  2. Wires the SmartSpectra IPC bridge (bindSmartSpectraIpc).
// 3. Grants camera and microphone permission to the app's own page only.  4. Hands the API key from .env
//    to the page only when live mode starts. The key is never logged.
// 5. Runs the local speech-to-text helper (stt-child.mjs). Sound and text stay in memory and are never logged.
'use strict';
const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, session, ipcMain, utilityProcess } = require('electron');
const { bindSmartSpectraIpc, SmartSpectraSDK } = require('@smartspectra/node-sdk/main');

const ROOT = path.join(__dirname, '..');

function readEnv() {
  const out = {};
  try {
    for (const line of fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch { /* no .env: demo mode only */ }
  return out;
}
const env = readEnv();
const apiKey = env.PRESAGE_API_KEY || process.env.PRESAGE_API_KEY || '';
const hasKey = apiKey.length > 10 && !/your[_-]?key|xxxx/i.test(apiKey);

// Developer switches (not needed to play): SF_AUTOPLAY=1 runs the demo by itself, SF_SHOTS=dir saves screenshots,
// SF_SIZE=1100x720 sets the window size. SF_HIDDEN=1 runs that demo with the window kept off screen, for
// automatic checks. A hidden window never runs live mode: it gets no API key and no camera or microphone.
// SF_PREVIEW=1 (hidden runs only) also saves dev-live-*.png: the live screens drawn without a camera, to check the layout. Never publish those.
const HIDDEN = process.env.SF_HIDDEN === '1';
const AUTOPLAY = HIDDEN || process.env.SF_AUTOPLAY === '1' ? 'demo' : process.env.SF_AUTOPLAY === 'live' ? 'live' : false;
const [WIDTH, HEIGHT] = /^(\d{3,4})x(\d{3,4})$/.exec(process.env.SF_SIZE || '')?.slice(1).map(Number) || [1280, 800];
if (HIDDEN) { // Chromium stops drawing a window that nobody can see; these keep the off-screen one drawing
  app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
  app.commandLine.appendSwitch('disable-renderer-backgrounding');
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
}
// SF_FAKE_CAMERA=clip.mjpeg makes Chromium play a video file as if it were the webcam. Used once during
// development to run the real SDK path end to end on a PC with no camera. Never needed to play.
// SF_FAKE_MIC=speech.wav does the same for the microphone (the file loops; it also makes the camera a fake one).
const { SF_FAKE_CAMERA, SF_FAKE_MIC } = process.env;
if (SF_FAKE_CAMERA || SF_FAKE_MIC) app.commandLine.appendSwitch('use-fake-device-for-media-stream');
if (SF_FAKE_CAMERA) app.commandLine.appendSwitch('use-file-for-fake-video-capture', SF_FAKE_CAMERA);
if (SF_FAKE_MIC) app.commandLine.appendSwitch('use-file-for-fake-audio-capture', SF_FAKE_MIC);
const SHOTS = process.env.SF_SHOTS || '';

// ---- voice: local Whisper in its own process ----
// SF_VOICE=0 turns the microphone and the model off. A fake camera without a fake microphone does too,
// because Chromium's stand-in microphone only beeps.
const VOICE = process.env.SF_VOICE !== '0' && !(SF_FAKE_CAMERA && !SF_FAKE_MIC) && !HIDDEN;
const MODELS = path.join(ROOT, 'models');
const modelReady = () => ['encoder_model_quantized.onnx', 'decoder_model_merged_quantized.onnx']
  .every((f) => fs.existsSync(path.join(MODELS, process.env.STT_MODEL || 'onnx-community/whisper-base.en', 'onnx', f)));
const LOAD_LIMIT = 180000, RUN_LIMIT = 20000, MAX_PCM = 16000 * 4 * 20; // 20 s of 16 kHz Float32
let stt = null, sttSeq = 0, sttQueue = Promise.resolve();
const sttWaiting = new Map();

function sttCall(msg, limit) {
  if (closing) return Promise.resolve({ error: 'the app is closing' }); // no new helper while the app shuts down
  if (!stt) {
    const { PRESAGE_API_KEY, ...childEnv } = process.env; // the helper has no use for the key
    const child = utilityProcess.fork(path.join(__dirname, 'stt-child.mjs'), [], { stdio: 'inherit', env: { ...childEnv, STT_MODELS: MODELS } });
    child.on('message', (m) => { sttWaiting.get(m.id)?.(m); });
    child.on('exit', () => { if (stt === child) stopStt(); });
    stt = child;
  }
  return new Promise((resolve) => {
    const id = ++sttSeq;
    const timer = setTimeout(() => finish({ error: 'timed out' }), limit);
    const finish = (m) => { clearTimeout(timer); sttWaiting.delete(id); resolve(m); };
    sttWaiting.set(id, finish);
    stt.postMessage({ ...msg, id });
  });
}
/** Stop the helper and answer everyone still waiting. The next call starts a fresh one. Resolves when the helper has exited. */
function stopStt() {
  const child = stt; stt = null;
  const gone = child ? new Promise((resolve) => child.once('exit', resolve)) : Promise.resolve();
  child?.kill();
  for (const finish of [...sttWaiting.values()]) finish({ error: 'voice process stopped' });
  return gone;
}
async function sttLoad() {
  if (!VOICE) return { ok: false };
  const r = await sttCall({ type: 'load' }, LOAD_LIMIT);
  if (!closing) console.log(r.error ? `[voice] model not loaded: ${r.error}` : `[voice] model ready in ${r.ms} ms`);
  if (r.error) stopStt();
  return { ok: !r.error };
}
async function sttRun(pcm) {
  const r = await sttCall({ type: 'run', pcm }, RUN_LIMIT);
  if (!closing) console.log(`[voice] ${(pcm.byteLength / 64000).toFixed(1)} s of sound: ${r.error ? `failed, ${r.error}` : `transcribed in ${r.ms} ms`}`);
  if (r.error) stopStt(); // do not leave a stuck run behind
  return { text: r.error ? '' : r.text };
}

// ---- clean exit ----
// The SDK measures on its own native threads, and they call back into this process about 30 times a second.
// If Electron starts to shut down while they still run, a callback lands after JavaScript has been switched off
// and the process dies with "FATAL ERROR: Error::ThrowAsJavaScriptException napi_throw" instead of exiting.
// So the app quits only after every SDK session has been stopped and destroyed: destroy() resolves once those
// threads are joined. The SDK's IPC bridge keeps its SDK objects private and does not wait for their teardown,
// so they are tracked here, on the class the bridge itself uses.
const EXIT_LIMIT = Number(process.env.SF_EXIT_LIMIT) || 8000; // ms the whole shutdown may take
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const liveSdks = new Set(); // SDK objects that may own a native session
let closing = false, safeToQuit = false, hadSession = false;
const sdkProto = SmartSpectraSDK?.prototype;
if (['start', 'sendFrame', 'stopAsync', 'destroy'].every((m) => typeof sdkProto?.[m] === 'function')) {
  const { start, sendFrame, destroy } = sdkProto;
  sdkProto.start = function (...args) {
    if (closing) throw new Error('the app is closing');
    liveSdks.add(this);
    hadSession = true;
    return start.apply(this, args);
  };
  // A frame that was still on its way from the page must not reach a session that is being stopped.
  sdkProto.sendFrame = function (...args) { return closing ? false : sendFrame.apply(this, args); };
  sdkProto.destroy = function (...args) {
    const done = Promise.resolve(destroy.apply(this, args));
    done.then(() => liveSdks.delete(this), () => {});
    return done;
  };
} else console.log('[exit] unexpected SDK version: the camera session cannot be closed before the app quits');
/** Stop, then destroy, every live session (the shutdown order in the SDK's README). True when none is left. */
async function endSdkSessions() {
  await Promise.all([...liveSdks].map(async (sdk) => {
    try { await sdk.stopAsync(); } catch { /* destroy() stops it as well */ }
    try { await sdk.destroy(); } catch { /* it stays in liveSdks */ }
  }));
  return liveSdks.size === 0;
}
/** End this process at once with the given exit code, without Electron's own teardown. Returns only if it could not. */
function endProcess(code) {
  try {
    const k32 = require('koffi').load('kernel32.dll'); // koffi comes with the SDK
    const self = k32.func('__stdcall', 'GetCurrentProcess', 'void *', [])();
    k32.func('__stdcall', 'TerminateProcess', 'bool', ['void *', 'uint'])(self, code);
  } catch { /* not Windows, or koffi is missing: the caller falls back */ }
}
// 'will-quit' comes after the last window has closed, whichever way the quit began: the X, Alt+F4, File > Exit, the page.
app.on('will-quit', (event) => {
  if (safeToQuit) return;
  event.preventDefault();
  if (closing) return; // already shutting down
  closing = true; // from here on: no new session, no more frames to the SDK, no shutdown noise in the log
  const live = liveSdks.size, t0 = Date.now();
  // Whatever happens below, the process ends. With a session still alive a normal quit would crash, so it is ended directly.
  setTimeout(() => {
    console.log(`[exit] shutdown did not finish within ${EXIT_LIMIT} ms. Ending the process.`);
    endProcess(1);
    try { process.kill(process.pid, 'SIGKILL'); } catch { safeToQuit = true; app.exit(1); }
  }, EXIT_LIMIT);
  const sdkDown = endSdkSessions().then((down) => {
    if (down && live) console.log(`[exit] camera session closed in ${Date.now() - t0} ms`);
    return down;
  });
  Promise.all([sdkDown, Promise.race([stopStt(), sleep(2000)])]).then(([down]) => {
    if (!down) return; // the timer above ends it
    // Not from inside the 'will-quit' call itself: with nothing to wait for, this point is reached before that
    // call has returned, and Electron ignores a quit that is asked for while it is still handling one.
    setImmediate(() => {
      safeToQuit = true;
      // After a camera session the process is ended directly, with exit code 0. The sessions are closed by now,
      // but Electron's own teardown is where the crash described above happened, and a native thread that is
      // slow to finish must not be able to bring it back. Nothing is lost: the game keeps no files.
      // SF_SOFT_EXIT=1 skips this and quits the normal way (for troubleshooting).
      if (hadSession && process.env.SF_SOFT_EXIT !== '1') endProcess(0);
      app.quit();
    });
  }, () => { /* the timer above ends it */ });
});

function createWindow() {
  const win = new BrowserWindow({
    width: WIDTH, height: HEIGHT, minWidth: 1100, minHeight: 720,
    backgroundColor: '#0c0a09', title: 'Straight Face', autoHideMenuBar: true, useContentSize: true,
    ...(HIDDEN ? { show: false, x: -9000, y: -9000, opacity: 0, skipTaskbar: true, focusable: false, type: 'toolbar' } : {}),
    webPreferences: {
      preload: path.join(ROOT, 'dist', 'preload.cjs'),
      contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: !HIDDEN,
    },
  });
  if (HIDDEN) { win.setIgnoreMouseEvents(true); win.showInactive(); } // shown, so that it draws, but see-through and far outside every screen
  if (HIDDEN) { // an automatic check must see what the page itself reports: errors, refused content, developer notes
    win.webContents.on('console-message', (e) => console.log(`[page ${e.level}] ${e.message}`));
    win.webContents.on('render-process-gone', (_e, d) => console.log(`[page error] the page process ended: ${d?.reason}`));
  }
  bindSmartSpectraIpc(win, { logger: (level, msg) => { if (level !== 'info' && !closing) console.log(`[smartspectra ${level}] ${msg}`); } });
  // The window only ever shows its own bundled page.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  // A page that has stopped answering must not be able to keep the window open: give it 3 s, then force it.
  win.on('close', () => setTimeout(() => { if (!win.isDestroyed()) win.destroy(); }, 3000));
  win.loadFile(path.join(ROOT, 'src', 'renderer', 'index.html'));
  if (process.env.SF_DEVTOOLS === '1') win.webContents.openDevTools({ mode: 'detach' });
  return win;
}

app.whenReady().then(() => {
  // Camera and microphone, and only for our own local page. The microphone is refused when voice is off.
  const allowed = HIDDEN ? [] : VOICE ? ['video', 'audio'] : ['video'];
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
    const url = (details && details.requestingUrl) || (wc && wc.getURL()) || '';
    const types = (details && details.mediaTypes) || [];
    const ok = types.length > 0 && types.every((t) => allowed.includes(t));
    callback(permission === 'media' && ok && url.startsWith('file://'));
  });
  session.defaultSession.setPermissionCheckHandler((wc, permission, origin, details) =>
    !HIDDEN && permission === 'media' && (details?.mediaType === undefined || allowed.includes(details.mediaType)) && String(origin || '').startsWith('file://'));

  ipcMain.handle('stage:config', () => ({ hasKey: hasKey && !HIDDEN, camHeight: Number(env.CAMERA_HEIGHT || process.env.CAMERA_HEIGHT || 480), autoplay: AUTOPLAY, speed: Number(process.env.SF_SPEED || 1), shots: !!SHOTS, preview: HIDDEN && process.env.SF_PREVIEW === '1', voice: VOICE, modelReady: modelReady() }));
  ipcMain.handle('stage:sttLoad', () => sttLoad());
  // one line at a time: two runs together would take CPU from the camera
  ipcMain.handle('stage:transcribe', (_e, pcm) => {
    if (!VOICE || !(pcm instanceof ArrayBuffer) || !pcm.byteLength || pcm.byteLength % 4 || pcm.byteLength > MAX_PCM) return { text: '' };
    return (sttQueue = sttQueue.then(() => sttRun(pcm)).catch(() => ({ text: '' })));
  });
  ipcMain.handle('stage:key', () => (hasKey && !HIDDEN ? apiKey : ''));
  ipcMain.handle('stage:shot', async (e, name) => {
    if (!SHOTS) return false;
    const img = await BrowserWindow.fromWebContents(e.sender).webContents.capturePage();
    fs.mkdirSync(SHOTS, { recursive: true });
    fs.writeFileSync(path.join(SHOTS, `${String(name).replace(/[^a-z0-9-]/gi, '_')}.png`), img.toPNG());
    return true;
  });
  ipcMain.handle('stage:quit', () => app.quit());
  ipcMain.on('stage:log', (_e, msg) => console.log(`[stage] ${msg}`)); // SDK status and errors, for troubleshooting
  createWindow();
});
app.on('window-all-closed', () => app.quit()); // the 'will-quit' handler stops the SDK and the voice helper first
