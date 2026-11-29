// Camera, microphone, audio level and connection quality helpers for video calls
const AUDIO = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };

export const mediaError = (e) => ({
  NotAllowedError: "Permission was denied. Allow the camera and microphone in the browser address bar, then press Retry.",
  PermissionDeniedError: "Permission was denied. Allow the camera and microphone in the browser address bar, then press Retry.",
  NotFoundError: "No camera or microphone was found on this device.",
  NotReadableError: "The device is being used by another app. Close that app and press Retry.",
  OverconstrainedError: "The selected device is not available.",
}[e?.name] || "Could not start the camera or microphone.");

// Audio and video are requested separately, so a blocked camera does not block the microphone
export async function getTrack(kind, { deviceId, facing, noise = true, lowRes = false } = {}) {
  const constraints = kind === "audio"
    ? { audio: { ...AUDIO, noiseSuppression: noise, echoCancellation: noise, autoGainControl: noise, ...(deviceId ? { deviceId: { exact: deviceId } } : {}) } }
    : { video: { ...(lowRes ? { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 24 } } : { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }), ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: facing || "user" } }) } };
  return (await navigator.mediaDevices.getUserMedia(constraints)).getTracks()[0];
}

// Calls back about 6 times a second with the loudness (0 to 1) of an audio track: drives the speaking indicator
export function watchLevel(track, cb) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return () => {};
  const ctx = new Ctx(), src = ctx.createMediaStreamSource(new MediaStream([track])), an = ctx.createAnalyser();
  an.fftSize = 512; src.connect(an);
  const buf = new Uint8Array(an.fftSize);
  const t = setInterval(() => {
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    an.getByteTimeDomainData(buf);
    let s = 0; for (const v of buf) { const d = (v - 128) / 128; s += d * d; }
    cb(Math.sqrt(s / buf.length));
  }, 150);
  return () => { clearInterval(t); try { src.disconnect(); } catch {} ctx.close().catch(() => {}); };
}

// Video quality steps used when the network is weak (the last step pauses video, audio keeps working)
export const LEVELS = [{ maxBitrate: 1500000, scale: 1, fps: 30 }, { maxBitrate: 600000, scale: 1.5, fps: 30 }, { maxBitrate: 250000, scale: 3, fps: 15 }];

export const classify = ({ rtt, loss }) => (loss > 0.08 || (rtt ?? 0) > 600 ? "poor" : loss > 0.02 || (rtt ?? 0) > 250 ? "fair" : "good");

// Reads round trip time and packet loss from a peer connection
export async function sample(pc, prev = { lost: 0, recv: 0 }) {
  const st = await pc.getStats();
  let rtt = null, lost = 0, recv = 0, outLoss = 0, outRtt = null;
  st.forEach((r) => {
    if (r.type === "candidate-pair" && r.nominated && r.state === "succeeded" && r.currentRoundTripTime != null) rtt = r.currentRoundTripTime * 1000;
    if (r.type === "inbound-rtp") { lost += r.packetsLost || 0; recv += r.packetsReceived || 0; }
    if (r.type === "remote-inbound-rtp") { outLoss = Math.max(outLoss, r.fractionLost || 0); if (r.roundTripTime != null) outRtt = r.roundTripTime * 1000; }
  });
  const dl = Math.max(0, lost - prev.lost), dr = Math.max(0, recv - prev.recv);
  return { rtt, loss: dl + dr > 0 ? dl / (dl + dr) : 0, outLoss, outRtt, lost, recv };
}
