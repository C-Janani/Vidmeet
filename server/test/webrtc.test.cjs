// Optional: npm i -D @roamhq/wrtc, then node test/webrtc.test.cjs
// Re-creates the negotiation steps used in Room.jsx between two real WebRTC peers
const { RTCPeerConnection, nonstandard } = require("@roamhq/wrtc");
const { RTCAudioSource, RTCVideoSource } = nonstandard;
let pass = 0, fail = 0;
const ok = (c, n) => { c ? pass++ : fail++; console.log(c ? "PASS" : "FAIL", n); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function media() {
  const a = new RTCAudioSource(), v = new RTCVideoSource(), w = 320, h = 240;
  const at = a.createTrack(), vt = v.createTrack();
  const timer = setInterval(() => {
    a.onData({ samples: new Int16Array(160).fill(1000), sampleRate: 16000, bitsPerSample: 16, channelCount: 1, numberOfFrames: 160 });
    v.onFrame({ width: w, height: h, data: new Uint8ClampedArray(w * h * 1.5).fill(120) });
  }, 20);
  return { a, v, at, vt, stop: () => clearInterval(timer), fresh: () => v.createTrack() };
}
function peer(name, m, initiator) {
  const pc = new RTCPeerConnection({ iceServers: [] });
  const e = { name, pc, initiator, got: [], a: null, v: null, session: initiator ? "S1" : null, pending: [] };
  pc.ontrack = (ev) => e.got.push(ev.track.kind);
  if (initiator) {
    e.a = pc.addTransceiver("audio", { direction: "sendrecv" }).sender;
    e.v = pc.addTransceiver("video", { direction: "sendrecv" }).sender;
    e.a.replaceTrack(m.at); e.v.replaceTrack(m.vt);
  }
  return e;
}
const stats = async (pc, kind) => { let n = 0; (await pc.getStats()).forEach((r) => { if (r.type === "inbound-rtp" && r.kind === kind) n += r.packetsReceived || 0; }); return n; };

(async () => {
  const mA = media(), mB = media();
  const A = peer("A", mA, true);
  // answerer side exactly as in onSignal(): created when the offer arrives, no transceivers added first
  const B = peer("B", mB, false);
  A.pc.onicecandidate = (ev) => ev.candidate && (B.pc.remoteDescription ? B.pc.addIceCandidate(ev.candidate) : B.pending.push(ev.candidate));
  B.pc.onicecandidate = (ev) => ev.candidate && A.pc.addIceCandidate(ev.candidate);

  const o = await A.pc.createOffer({ iceRestart: false }); await A.pc.setLocalDescription(o);
  await B.pc.setRemoteDescription(A.pc.localDescription);
  B.pc.getTransceivers().forEach((t) => { t.direction = "sendrecv"; if (t.receiver.track.kind === "audio") B.a = t.sender; else B.v = t.sender; });
  await B.a.replaceTrack(mB.at); await B.v.replaceTrack(mB.vt);
  B.pending.splice(0).forEach((c) => B.pc.addIceCandidate(c));
  const ans = await B.pc.createAnswer(); await B.pc.setLocalDescription(ans);
  await A.pc.setRemoteDescription(B.pc.localDescription);

  for (let i = 0; i < 50 && !(["connected", "completed"].includes(A.pc.iceConnectionState) && ["connected", "completed"].includes(B.pc.iceConnectionState)); i++) await wait(100);
  ok(["connected", "completed"].includes(A.pc.iceConnectionState) && ["connected", "completed"].includes(B.pc.iceConnectionState), "both peers connect");
  ok(B.pc.getTransceivers().length === 2, "answerer reuses the 2 transceivers (no extra m-lines)");
  ok(B.pc.getTransceivers().every((t) => t.currentDirection === "sendrecv"), "answerer direction is sendrecv after setting it post offer");
  ok(A.got.includes("audio") && A.got.includes("video"), "initiator receives audio and video tracks (ontrack)");
  ok(B.got.includes("audio") && B.got.includes("video"), "answerer receives audio and video tracks (ontrack)");
  await wait(1500);
  ok((await stats(B.pc, "video")) > 0 && (await stats(B.pc, "audio")) > 0, "answerer gets media packets from initiator");
  ok((await stats(A.pc, "video")) > 0 && (await stats(A.pc, "audio")) > 0, "initiator gets media packets from answerer (replaceTrack after offer works)");

  // camera off then on again: replaceTrack(null) and a new track, no renegotiation
  const before = await stats(B.pc, "video");
  await A.v.replaceTrack(null); await wait(500);
  const nb = mA.fresh(); await A.v.replaceTrack(nb); await wait(1500);
  const after = await stats(B.pc, "video");
  ok(after > before, "video resumes after camera off/on with replaceTrack only");

  // low bandwidth: encoding parameters
  let paramsOk = true;
  try { const p = A.v.getParameters(); if (!p.encodings?.length) p.encodings = [{}]; Object.assign(p.encodings[0], { maxBitrate: 250000, scaleResolutionDownBy: 3, maxFramerate: 15 }); await A.v.setParameters(p); } catch (e) { paramsOk = e.message; }
  console.log(paramsOk === true ? "PASS" : "INFO", "setParameters for bitrate limits:", paramsOk === true ? "accepted" : paramsOk + " (browser support differs; the app ignores this error)");

  // network interruption: ICE restart with the same session
  const ufragBefore = A.pc.localDescription.sdp.match(/a=ice-ufrag:(\S+)/)[1];
  const ro = await A.pc.createOffer({ iceRestart: true }); await A.pc.setLocalDescription(ro);
  await B.pc.setRemoteDescription(A.pc.localDescription);
  const ra = await B.pc.createAnswer(); await B.pc.setLocalDescription(ra);
  await A.pc.setRemoteDescription(B.pc.localDescription);
  const ufragAfter = A.pc.localDescription.sdp.match(/a=ice-ufrag:(\S+)/)[1];
  ok(ufragBefore !== ufragAfter, "ICE restart creates fresh connection details");
  await wait(1500);
  const b2 = await stats(B.pc, "audio"); await wait(800);
  ok((await stats(B.pc, "audio")) > b2 && ["connected", "completed"].includes(B.pc.iceConnectionState), "media keeps flowing after ICE restart");

  // rejoin: a brand new connection (new session) replaces the old one
  B.pc.close();
  const B2 = peer("B2", mB, false);
  const A2 = peer("A2", mA, true);
  A2.pc.onicecandidate = (ev) => ev.candidate && (B2.pc.remoteDescription ? B2.pc.addIceCandidate(ev.candidate) : B2.pending.push(ev.candidate));
  B2.pc.onicecandidate = (ev) => ev.candidate && A2.pc.addIceCandidate(ev.candidate);
  const o2 = await A2.pc.createOffer(); await A2.pc.setLocalDescription(o2);
  await B2.pc.setRemoteDescription(A2.pc.localDescription);
  B2.pc.getTransceivers().forEach((t) => { t.direction = "sendrecv"; if (t.receiver.track.kind === "audio") B2.a = t.sender; else B2.v = t.sender; });
  await B2.a.replaceTrack(mB.at); await B2.v.replaceTrack(mB.vt);
  B2.pending.splice(0).forEach((c) => B2.pc.addIceCandidate(c));
  const a2 = await B2.pc.createAnswer(); await B2.pc.setLocalDescription(a2);
  await A2.pc.setRemoteDescription(B2.pc.localDescription);
  for (let i = 0; i < 50 && !["connected", "completed"].includes(A2.pc.iceConnectionState); i++) await wait(100);
  await wait(1200);
  ok(["connected", "completed"].includes(A2.pc.iceConnectionState) && (await stats(B2.pc, "video")) > 0, "rebuilding the connection after a refresh works");

  console.log(`\n${pass} passed, ${fail} failed`);
  [mA, mB].forEach((m) => m.stop());
  [A, B, A2, B2].forEach((x) => x.pc.close());
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error("ERROR", e); process.exit(1); });
