// src/signals/smartspectra.js — LIVE source: Presage SmartSpectra SDK (Electron renderer side).
// Opens the chosen camera, hands the stream to the SDK, and turns the SDK's `metrics` packets
// into the game's flat events. Frames are processed on this computer; see README for what the
// SDK sends to Presage.
import { SmartSpectraSDK, ProcessingStatus, ValidationCode, SmartSpectraErrorCode,
  breathingMetrics, cardioMetrics, faceMetrics } from '@smartspectra/node-sdk/renderer';
import { decodeMetrics } from '@smartspectra/node-sdk/messages';
import { Emitter } from './emitter.js';
import { createNormalizer } from './normalize.js';

/** Plain-language versions of the SDK's framing hints. */
const HINTS = {
  [ValidationCode.kOk]: 'Signal locked. Hold steady.',
  [ValidationCode.kNoFaceFound]: 'No face found. Sit in front of the camera.',
  [ValidationCode.kMultipleFacesFound]: 'More than one face. Only one person can be on stage.',
  [ValidationCode.kFaceNotCentered]: 'Move to the middle of the frame.',
  [ValidationCode.kFaceSizeOutOfRange]: 'Adjust your distance from the camera.',
  [ValidationCode.kTooDark]: 'Too dark. Add light in front of you.',
  [ValidationCode.kTooBright]: 'Too bright. Soften the light.',
  [ValidationCode.kChestNotVisible]: 'Show your chest and shoulders so breathing can be read.',
  [ValidationCode.kCameraTuning]: 'Camera is adjusting. One moment.',
  [ValidationCode.kFrameRateTooLow]: 'Camera is too slow. Close other apps using it.',
  [ValidationCode.kExcessiveMotion]: 'Too much movement. Hold steady.',
  [ValidationCode.kFaceTooClose]: 'Too close. Move back a little.',
  [ValidationCode.kFaceTooFar]: 'Too far. Move closer.',
  [ValidationCode.kFaceTooHigh]: 'Your face is too high in the frame.',
  [ValidationCode.kFaceTooLow]: 'Your face is too low in the frame.',
  [ValidationCode.kFaceNotForward]: 'Face the camera.',
};
/** A stable name for each framing code, so the page can give advice on it without knowing the SDK's numbers. */
const ISSUES = {
  [ValidationCode.kNoFaceFound]: 'noFace', [ValidationCode.kMultipleFacesFound]: 'manyFaces', [ValidationCode.kFaceNotCentered]: 'offCentre',
  [ValidationCode.kFaceSizeOutOfRange]: 'distance', [ValidationCode.kTooDark]: 'dark', [ValidationCode.kTooBright]: 'bright',
  [ValidationCode.kChestNotVisible]: 'chest', [ValidationCode.kCameraTuning]: 'tuning', [ValidationCode.kFrameRateTooLow]: 'slow',
  [ValidationCode.kExcessiveMotion]: 'motion', [ValidationCode.kFaceTooClose]: 'close', [ValidationCode.kFaceTooFar]: 'far',
  [ValidationCode.kFaceTooHigh]: 'high', [ValidationCode.kFaceTooLow]: 'low', [ValidationCode.kFaceNotForward]: 'turned',
};
const ERRORS = {
  [SmartSpectraErrorCode.kAuthenticationFailed]: 'Presage did not accept the API key. Check PRESAGE_API_KEY in .env.',
  [SmartSpectraErrorCode.kCreditExhausted]: 'Your Presage credits have run out.',
  [SmartSpectraErrorCode.kNetworkError]: 'No connection to Presage. The SDK needs internet to sign in.',
  [SmartSpectraErrorCode.kServerError]: 'Presage servers returned an error. Try again in a minute.',
  [SmartSpectraErrorCode.kInputUnavailable]: 'The camera could not be opened. Is another app using it?',
  [SmartSpectraErrorCode.kSustainedLowFrameRate]: 'The camera stayed too slow to measure. Add light in front of you, close other apps and try again.',
  [SmartSpectraErrorCode.kMetricNotAuthorized]: 'This API key is not allowed to use one of the requested signals.',
};

export async function listCameras() {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.filter((d) => d.kind === 'videoinput').map((d, i) => ({ id: d.deviceId, name: d.label || `Camera ${i + 1}` }));
}

/** Phone-as-webcam and other software cameras/microphones: often installed but not actually sending a picture. */
export const isVirtualDevice = (label) => /droidcam|iriun|camo|epoccam|ivcam|obs|virtual|ndi|snap camera|manycam/i.test(label || '');

/**
 * Open the default camera or microphone; if that turned out to be a software device and a real one is plugged in,
 * switch to the real one. Without this, an installed DroidCam beats a USB webcam and shows a plain green picture.
 */
export async function openPreferReal(kind, constraints) {
  const key = kind === 'videoinput' ? 'video' : 'audio';
  let stream = await navigator.mediaDevices.getUserMedia(constraints);
  const track = stream.getTracks()[0];
  if (!isVirtualDevice(track?.label)) return stream;
  const real = (await navigator.mediaDevices.enumerateDevices())
    .find((d) => d.kind === kind && d.label && !isVirtualDevice(d.label) && !['default', 'communications'].includes(d.deviceId));
  if (!real) return stream;
  stream.getTracks().forEach((t) => t.stop());
  return navigator.mediaDevices.getUserMedia({ ...constraints, [key]: { ...constraints[key], deviceId: { exact: real.deviceId } } });
}

/**
 * Many webcams drop to about 20 frames a second while auto exposure is on (their "low light" mode), which is under
 * what the SDK needs. Measured on a generic 1080p USB webcam: auto = 20 fps, manual at the SAME exposure time = 30 fps.
 * So: let auto exposure settle, then freeze it at the value it chose (never longer than one 30 fps frame).
 */
export async function lockExposure(track) {
  try {
    const caps = track?.getCapabilities?.() || {};
    if (!caps.exposureMode?.includes('manual') || !caps.exposureTime) return false;
    await new Promise((r) => setTimeout(r, 1500));
    const cur = track.getSettings().exposureTime;
    const time = Math.min(Math.max(cur || 156, caps.exposureTime.min), Math.min(caps.exposureTime.max, 300)); // unit: 0.1 ms
    await track.applyConstraints({ advanced: [{ exposureMode: 'manual', exposureTime: time }] });
    return true;
  } catch { return false; }
}

export class SmartSpectraSource extends Emitter {
  kind = 'live';
  #stat = { n: 0, bytes: 0, ms: 0 }; #sdk = null; #stream = null; #origin = 0; #norm = null; #apiKey; #deviceId; #telemetry; #height;
  /** @param {{apiKey:string, deviceId?:string, telemetry?:boolean, height?:number}} o  height: 720 (SDK default) or 480 (lighter on slow PCs) */
  constructor({ apiKey, deviceId = null, telemetry = false, height = 720 }) {
    super();
    this.#apiKey = apiKey; this.#deviceId = deviceId; this.#telemetry = telemetry; this.#height = height;
  }
  get deviceId() { return this.#deviceId; }
  static get sdkVersion() { return SmartSpectraSDK.version; }
  now() { return Date.now() - this.#origin; }
  cue() { /* a real person is on camera: nothing to tell the SDK */ }

  async start() {
    this.emit('status', { state: 'starting', ok: false, hint: 'Opening the camera…' });
    // This stream is video only: "talking" comes from the SDK watching the mouth. The microphone is opened
    // separately in src/renderer/voice.js, only to write down the lines.
    const want = { audio: false,
      video: { width: { ideal: this.#height === 480 ? 640 : 1280 }, height: { ideal: this.#height }, frameRate: { ideal: 30 },
        ...(this.#deviceId ? { deviceId: { exact: this.#deviceId } } : {}) } };
    // No camera chosen yet: take the default, but prefer a real webcam over a phone-as-webcam driver.
    this.#stream = this.#deviceId ? await navigator.mediaDevices.getUserMedia(want) : await openPreferReal('videoinput', want);
    this.#deviceId = this.#stream.getVideoTracks()[0]?.getSettings().deviceId || this.#deviceId;
    await lockExposure(this.#stream.getVideoTracks()[0]);
    this.emit('stream', this.#stream);

    this.#origin = Date.now();
    this.#norm = createNormalizer({ origin: this.#origin });
    const sdk = new SmartSpectraSDK({
      apiKey: this.#apiKey,
      requestedMetrics: [...breathingMetrics, ...cardioMetrics, ...faceMetrics],
      enableTelemetry: this.#telemetry,
    });
    this.#sdk = sdk;
    sdk.on('processingStatus', (s) => {
      if (s === ProcessingStatus.kRunning) this.emit('status', { state: 'running', ok: false, hint: 'Reading… looking for your face.' });
      else if (s === ProcessingStatus.kStarting) this.emit('status', { state: 'starting', ok: false, hint: 'Signing in to Presage…' });
      else if (s === ProcessingStatus.kError) this.emit('status', { state: 'error', ok: false, hint: 'The SDK stopped with an error.' });
    });
    sdk.on('validationStatus', (code, _ts, hint) => {
      this.emit('status', { state: 'running', ok: code === ValidationCode.kOk, code, issue: code === ValidationCode.kOk ? '' : ISSUES[code] || 'other', hint: HINTS[code] || hint || 'Adjust your position.' });
    });
    sdk.on('metrics', (buf) => {
      const t0 = performance.now();
      let m;
      try { m = decodeMetrics(buf); } catch (e) { console.warn('metrics decode failed', e); return; }
      for (const ev of this.#norm.push(m)) this.emit('event', ev);
      this.#stat.n++; this.#stat.bytes += buf.byteLength; this.#stat.ms += performance.now() - t0;
    });
    sdk.on('error', (code, message, retryable) => {
      this.emit('error', { code, message: ERRORS[code] || message || 'SmartSpectra error.', retryable, raw: message });
    });
    // frame-rate meter: the SDK needs about 25+ frames a second. Reported through 'fps' for troubleshooting.
    let sent = 0, dropped = 0;
    sdk.on('frameSentThrough', (ok) => { if (ok) sent++; else dropped++; });
    const meter = setInterval(() => {
      if (this.#sdk !== sdk) { clearInterval(meter); return; }
      const s = this.#stream?.getVideoTracks()[0]?.getSettings() || {};
      this.emit('fps', { processed: sent / 5, dropped: dropped / 5, width: s.width, height: s.height, nominal: s.frameRate,
        packets: this.#stat.n / 5, bytes: this.#stat.n ? this.#stat.bytes / this.#stat.n : 0, ms: this.#stat.n ? this.#stat.ms / this.#stat.n : 0 });
      sent = 0; dropped = 0; this.#stat = { n: 0, bytes: 0, ms: 0 };
    }, 5000);
    sdk.useMediaStream(this.#stream);
    await sdk.start();
  }

  async stop() {
    try { if (this.#sdk) await this.#sdk.stop(); } catch { /* already stopped */ }
    try { this.#sdk?.destroy(); } catch { /* ignore */ }
    this.#sdk = null;
    for (const t of this.#stream?.getTracks() || []) t.stop(); // camera light goes off here
    this.#stream = null;
    this.emit('status', { state: 'stopped', ok: false, hint: '' });
  }
}
