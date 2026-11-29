import { useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { io } from "socket.io-client";
import { api } from "../api.js";
import { useApp } from "../context.jsx";
import { Icon } from "../icons.jsx";
import { fmt, bytes } from "../util.js";
import { getTrack, mediaError, watchLevel, sample, classify, LEVELS } from "../meeting/rtc.js";

const API = import.meta.env.VITE_API_URL;
const SOCKET = import.meta.env.VITE_SOCKET_URL || (API && /^https?:/.test(API) ? new URL(API).origin : undefined);
const EMOJIS = ["😀", "😂", "😍", "👍", "👏", "🙏", "🎉", "❤️", "🔥", "😮", "😢", "🤔"];
const REACT = ["💖", "👍", "🎉", "👏", "😂", "😮", "😢", "🤔", "👎"];   // quick reactions (sent as a one-emoji chat message and floated over the call)
const isMod = (p) => p?.role === "host" || p?.role === "cohost";

function Tile({ name, stream, local, p, speaking, quality, pinned, onPin, sink }) {
  const ref = useRef();
  useEffect(() => { if (ref.current && ref.current.srcObject !== (stream || null)) ref.current.srcObject = stream || null; }, [stream]);
  useEffect(() => { ref.current?.setSinkId?.(sink || "").catch(() => {}); }, [sink]);
  const show = !!stream?.getVideoTracks().length && (p.cam || p.sharing);
  return (
    <div className={"vt" + (speaking ? " sp" : "")} onDoubleClick={onPin} title="Double-click to pin">
      <video ref={ref} autoPlay playsInline muted={local} className={show ? "" : "off"} style={{ ...(local && !p.sharing ? { transform: "scaleX(-1)" } : {}), objectFit: p.sharing ? "contain" : "cover" }} />
      {!show && <div className="vav"><span className="av big">{name[0]?.toUpperCase()}</span></div>}
      <div className="vl">
        <span>{name}{local ? " (You)" : ""}</span>
        {p.role === "host" && <span className="tag" style={{ color: "#000" }}>Host</span>}
        {p.role === "cohost" && <span className="tag" style={{ color: "#000" }}>Co-host</span>}
        {p.hand && <span className="hand-b"><i>✋</i> Hand raised</span>}{p.sharing && <Icon n="screen" />}{pinned && <span>📌</span>}
      </div>
      {!p.mic && <span className="mb" title="Microphone is off"><Icon n="micoff" /></span>}
      {!local && quality && <span className={"qb " + quality} title={`Connection: ${quality}`}>▂▄▆ {quality}</span>}
      {p.connected === false && <div className="ov">Reconnecting…</div>}
    </div>
  );
}

// Camera preview on the "Ready to join?" screen
function Preview({ stream, on }) {
  const ref = useRef();
  useEffect(() => { if (ref.current && ref.current.srcObject !== (stream || null)) ref.current.srcObject = stream || null; }, [stream]);
  return <video ref={ref} autoPlay playsInline muted style={{ transform: "scaleX(-1)", opacity: on ? 1 : 0 }} />;
}

export default function Room() {
  const { id } = useParams();
  const { user, ready, say } = useApp();
  const nav = useNavigate();
  const myId = String(user?.id);

  const [phase, setPhase] = useState("check");        // check | prejoin | joining | in | ended
  const [info, setInfo] = useState(null), [msg, setMsg] = useState(""), [passcode, setPasscode] = useState("");
  const [ui, setUi] = useState({ mic: false, cam: false, sharing: false, hand: false, audioOnly: false, paused: false, dataSaver: false, noise: true });
  const uiRef = useRef(ui);
  const patch = (p) => { uiRef.current = { ...uiRef.current, ...p }; setUi(uiRef.current); };
  const [me, setMe] = useState(null), [peers, setPeersState] = useState({}), peersRef = useRef({});
  const setPeers = (fn) => { peersRef.current = fn(peersRef.current); setPeersState(peersRef.current); };
  const [streams, setStreams] = useState({}), [speaking, setSpeaking] = useState({}), [quality, setQuality] = useState({});
  const [settings, setSettings] = useState({ locked: false, defaults: { share: true, chat: true }, recording: false });
  const [panel, setPanel] = useState(null), [msgs, setMsgs] = useState([]), [unread, setUnread] = useState(0);
  const [text, setText] = useState(""), [emoji, setEmoji] = useState(false), [pinned, setPinned] = useState(null), [showSet, setShowSet] = useState(false);
  const [mediaErr, setMediaErr] = useState({}), [tick, setTick] = useState(0), [net, setNet] = useState("ok"), [now, setNow] = useState(Date.now());
  const [facing, setFacing] = useState("user"), [devs, setDevs] = useState({ mic: [], cam: [], out: [] }), [sel, setSel] = useState({ mic: "", cam: "", out: "" });
  const [recording, setRecording] = useState(false);
  const [menu, setMenu] = useState(null), [floats, setFloats] = useState([]), [note, setNote] = useState("");   // menu: mic | cam | more | react | join

  const L = useRef({ audio: null, video: null, screen: null });
  const sockRef = useRef(null), pcs = useRef(new Map()), iceRef = useRef([]), watchers = useRef({}), levelRef = useRef({ lvl: 0, up: 0, down: 0 });
  const timeRef = useRef({ start: 0, offset: 0 }), panelRef = useRef(null), recRef = useRef(null), joinedOnce = useRef(false), passRef = useRef("");
  panelRef.current = panel;
  const bump = () => setTick((t) => t + 1);
  const sock = () => sockRef.current;
  const mod = isMod(me);

  // ---------- local camera and microphone ----------
  const refreshDevices = async () => {
    try {
      const d = await navigator.mediaDevices.enumerateDevices();
      setDevs({ mic: d.filter((x) => x.kind === "audioinput"), cam: d.filter((x) => x.kind === "videoinput"), out: d.filter((x) => x.kind === "audiooutput") });
    } catch {}
  };
  const wireEnded = (track, label) => {
    track.onended = () => {
      if (L.current[track.kind === "audio" ? "audio" : "video"] !== track) return;
      say(`Your ${label} was disconnected`);
      L.current[track.kind === "audio" ? "audio" : "video"] = null;
      patch(track.kind === "audio" ? { mic: false } : { cam: false });
      syncAllVideo(); bump(); pushState(); refreshDevices();
    };
  };
  const startMedia = async () => {
    const errs = {};
    if (!L.current.audio) { try { const t = await getTrack("audio", { deviceId: sel.mic, noise: uiRef.current.noise }); L.current.audio = t; wireEnded(t, "microphone"); patch({ mic: true }); } catch (e) { errs.audio = mediaError(e); } }
    if (!L.current.video) { try { const t = await getTrack("video", { deviceId: sel.cam, facing }); L.current.video = t; wireEnded(t, "camera"); patch({ cam: true }); } catch (e) { errs.video = mediaError(e); } }
    setMediaErr(errs); refreshDevices(); bump();
    return errs;
  };
  const videoTrack = () => (uiRef.current.audioOnly || uiRef.current.paused ? null : L.current.screen || L.current.video);
  const syncVideo = (e) => e.v?.replaceTrack(videoTrack()).catch(() => {});
  const syncAllVideo = () => pcs.current.forEach(syncVideo);
  const pushState = () => sock()?.emit("state", { mic: uiRef.current.mic && !!L.current.audio, cam: !!videoTrack(), sharing: uiRef.current.sharing });
  const localStream = useMemo(() => new MediaStream([L.current.screen || L.current.video].filter(Boolean)), [tick]);

  const toggleMic = async () => {
    if (!L.current.audio) { const er = await startMedia(); if (!L.current.audio) return say(er.audio || "Microphone not available"); }
    const on = !uiRef.current.mic; L.current.audio.enabled = on; patch({ mic: on }); pushState();
  };
  const toggleCam = async () => {
    if (uiRef.current.cam && L.current.video) { L.current.video.stop(); L.current.video = null; patch({ cam: false }); }
    else { try { const t = await getTrack("video", { deviceId: sel.cam, facing, lowRes: levelRef.current.lvl >= 1 }); L.current.video = t; wireEnded(t, "camera"); patch({ cam: true }); } catch (e) { return say(mediaError(e)); } }
    syncAllVideo(); bump(); pushState();
  };
  const flip = async () => {
    const next = facing === "user" ? "environment" : "user";
    if (!L.current.video) { setFacing(next); return; }
    L.current.video.stop();
    try { const t = await getTrack("video", { facing: next }); L.current.video = t; wireEnded(t, "camera"); setFacing(next); }
    catch (e) { say("Could not switch the camera. " + mediaError(e)); try { L.current.video = await getTrack("video", { facing }); } catch { L.current.video = null; patch({ cam: false }); } }
    syncAllVideo(); bump(); pushState();
  };
  const changeDevice = async (kind, deviceId) => {
    setSel((s) => ({ ...s, [kind]: deviceId }));
    if (kind === "out") return;
    try {
      const t = await getTrack(kind === "mic" ? "audio" : "video", { deviceId, noise: uiRef.current.noise });
      const key = kind === "mic" ? "audio" : "video";
      L.current[key]?.stop(); L.current[key] = t; wireEnded(t, kind === "mic" ? "microphone" : "camera");
      if (kind === "mic") { t.enabled = uiRef.current.mic; pcs.current.forEach((e) => e.a?.replaceTrack(t).catch(() => {})); startLocalWatch(); } else { syncAllVideo(); }
      bump();
    } catch (e) { say(mediaError(e)); }
  };
  const setNoise = async (on) => {
    patch({ noise: on });
    try { await L.current.audio?.applyConstraints({ noiseSuppression: on, echoCancellation: on, autoGainControl: on }); } catch {}
  };
  const stopShare = () => { L.current.screen?.stop(); L.current.screen = null; patch({ sharing: false }); syncAllVideo(); bump(); pushState(); };
  const toggleShare = async () => {
    if (uiRef.current.sharing) return stopShare();
    if (!(me?.perms?.share || mod)) return say("The host has not allowed you to share your screen");
    if (!navigator.mediaDevices?.getDisplayMedia) return say("Screen sharing is not supported on this device");
    try {
      const s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 15 }, audio: false });
      const t = s.getVideoTracks()[0]; t.onended = stopShare; L.current.screen = t;
      patch({ sharing: true }); syncAllVideo(); bump(); pushState();
    } catch (e) { if (e.name !== "NotAllowedError") say("Could not start screen sharing"); }
  };

  // ---------- speaking indicator ----------
  const watchSpeaking = (key, track) => {
    watchers.current[key]?.();
    watchers.current[key] = watchLevel(track, (lvl) => setSpeaking((s) => { const on = lvl > 0.03; return s[key] === on ? s : { ...s, [key]: on }; }));
  };
  const startLocalWatch = () => { if (L.current.audio) watchSpeaking("me", L.current.audio); };

  // ---------- peer connections (every person connects directly to every other person) ----------
  const applyLevel = async (e) => {
    const lv = Math.min(2, Math.max(levelRef.current.lvl, uiRef.current.dataSaver ? 2 : 0, Object.keys(peersRef.current).length >= 5 ? 1 : 0)), c = LEVELS[lv];
    try {
      if (!e.v) return;
      const p = e.v.getParameters(); if (!p.encodings?.length) p.encodings = [{}];
      Object.assign(p.encodings[0], { maxBitrate: c.maxBitrate, scaleResolutionDownBy: c.scale, maxFramerate: c.fps });
      await e.v.setParameters(p);
    } catch {}
  };
  const attach = (e) => { e.a?.replaceTrack(L.current.audio).catch(() => {}); syncVideo(e); applyLevel(e); };
  const closePeer = (pid) => {
    const e = pcs.current.get(pid);
    if (e) { clearTimeout(e.t); e.pc.onicecandidate = e.pc.ontrack = e.pc.oniceconnectionstatechange = null; e.pc.close(); pcs.current.delete(pid); }
    watchers.current[pid]?.(); delete watchers.current[pid];
    setStreams((s) => { const { [pid]: _x, ...r } = s; return r; }); setQuality((s) => { const { [pid]: _x, ...r } = s; return r; });
  };
  async function offer(pid, iceRestart = false) {
    const e = pcs.current.get(pid); if (!e) return;
    try { const o = await e.pc.createOffer({ iceRestart }); await e.pc.setLocalDescription(o); sock()?.emit("signal", { to: pid, data: { sdp: e.pc.localDescription, session: e.session } }); } catch (x) { console.warn("offer failed", x); }
  }
  const makePc = (pid, initiator) => {
    closePeer(pid);
    const pc = new RTCPeerConnection({ iceServers: iceRef.current });
    const e = { pc, stream: new MediaStream(), initiator, session: crypto.randomUUID(), pending: [], a: null, v: null, lost: 0, recv: 0, t: null };
    pcs.current.set(pid, e);
    pc.onicecandidate = (ev) => ev.candidate && sock()?.emit("signal", { to: pid, data: { candidate: ev.candidate, session: e.session } });
    pc.ontrack = (ev) => {
      if (!e.stream.getTracks().includes(ev.track)) e.stream.addTrack(ev.track);
      setStreams((s) => ({ ...s, [pid]: e.stream }));
      if (ev.track.kind === "audio") watchSpeaking(pid, ev.track);
    };
    pc.oniceconnectionstatechange = () => {   // network drop: restart ICE to recover without leaving the call
      const st = pc.iceConnectionState;
      if (st === "connected" || st === "completed") return clearTimeout(e.t);
      if (st === "disconnected" || st === "failed") {
        clearTimeout(e.t);
        e.t = setTimeout(() => {
          if (pcs.current.get(pid) !== e || ["connected", "completed"].includes(pc.iceConnectionState)) return;
          e.initiator ? offer(pid, true) : sock()?.emit("signal", { to: pid, data: { restart: true } });
        }, st === "failed" ? 0 : 4000);
      }
    };
    if (initiator) {
      e.a = pc.addTransceiver("audio", { direction: "sendrecv" }).sender;
      e.v = pc.addTransceiver("video", { direction: "sendrecv" }).sender;
      attach(e);
    }
    return e;
  };
  const flush = (e) => e.pending.splice(0).forEach((c) => e.pc.addIceCandidate(c).catch(() => {}));
  async function onSignal({ from, data }) {
    let e = pcs.current.get(from);
    try {
      if (data.sdp) {
        if (data.sdp.type === "offer") {
          if (!e || e.session !== data.session) { e = makePc(from, false); e.session = data.session; }
          await e.pc.setRemoteDescription(data.sdp);
          e.pc.getTransceivers().forEach((t) => { t.direction = "sendrecv"; if (t.receiver.track.kind === "audio") e.a = t.sender; else e.v = t.sender; });
          attach(e); flush(e);
          const ans = await e.pc.createAnswer(); await e.pc.setLocalDescription(ans);
          sock()?.emit("signal", { to: from, data: { sdp: e.pc.localDescription, session: e.session } });
        } else if (e && e.session === data.session) { await e.pc.setRemoteDescription(data.sdp); flush(e); }
      } else if (data.candidate) {
        if (!e || e.session !== data.session) return;
        e.pc.remoteDescription ? await e.pc.addIceCandidate(data.candidate).catch(() => {}) : e.pending.push(data.candidate);
      } else if (data.restart && e?.initiator) offer(from, true);
    } catch (x) { console.warn("signal failed", x); }
  }

  // ---------- connection quality and low bandwidth adaptation ----------
  useEffect(() => {
    if (phase !== "in") return;
    const t = setInterval(async () => {
      const q = {}; let target = 0;
      for (const [pid, e] of pcs.current) {
        try {
          const s = await sample(e.pc, e); e.lost = s.lost; e.recv = s.recv;
          q[pid] = classify(s);
          const inbound = q[pid] === "poor" ? 2 : q[pid] === "fair" ? 1 : 0;
          const outbound = s.outLoss > 0.25 || (s.outRtt ?? 0) > 1500 ? 3 : s.outLoss > 0.08 ? 2 : s.outLoss > 0.03 ? 1 : 0;
          target = Math.max(target, inbound, outbound);
        } catch {}
      }
      setQuality(q);
      const l = levelRef.current;                       // go down quickly, come back slowly
      if (target > l.lvl) { l.up++; l.down = 0; if (l.up >= 2) { l.lvl = target; l.up = 0; } }
      else if (target < l.lvl) { l.down++; l.up = 0; if (l.down >= 4) { l.lvl = l.lvl - 1; l.down = 0; } }
      else { l.up = 0; l.down = 0; }
      const paused = l.lvl >= 3;
      if (paused !== uiRef.current.paused) { patch({ paused }); say(paused ? "Weak network: video paused to keep the audio clear" : "Network recovered: video resumed"); syncAllVideo(); pushState(); }
      pcs.current.forEach(applyLevel);
    }, 3000);
    return () => clearInterval(t);
  }, [phase]);

  useEffect(() => { if (phase !== "in") return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [phase]);

  // ---------- joining ----------
  const cleanup = () => {
    stopRecording(false);
    sock()?.removeAllListeners(); sock()?.disconnect(); sockRef.current = null;
    [...pcs.current.keys()].forEach(closePeer);
    Object.values(watchers.current).forEach((w) => w()); watchers.current = {};
    ["audio", "video", "screen"].forEach((k) => { L.current[k]?.stop?.(); L.current[k] = null; });
  };
  const finish = (text) => { sessionStorage.removeItem("mtg:" + id); cleanup(); setMsg(text); setPhase("ended"); };

  const connectSocket = () => {
    const s = io(SOCKET, { auth: { token: localStorage.getItem("token") }, transports: ["websocket", "polling"], reconnectionDelayMax: 4000 });
    sockRef.current = s;
    const doJoin = () => s.emit("join", { roomId: id, passcode: passRef.current, mic: uiRef.current.mic && !!L.current.audio, cam: !!videoTrack() }, (r) => {
      if (r?.error) {
        if (!joinedOnce.current && r.error === "passcode") { cleanup(); setMsg(r.message); setPhase("prejoin"); return; }
        return finish(r.message);
      }
      joinedOnce.current = true; setNet("ok");
      timeRef.current = { start: r.startedAt, offset: r.serverTime - Date.now() };
      setMe(r.you); setSettings(r.settings); setMsgs(r.chat.map((m) => ({ ...m, ts: m.ts })));
      setPeers(() => Object.fromEntries(r.peers.map((p) => [p.pid, p])));
      const ids = new Set(r.peers.map((p) => p.pid));
      [...pcs.current.keys()].forEach((pid) => { if (!ids.has(pid)) closePeer(pid); });
      r.peers.forEach((p) => { makePc(p.pid, true); offer(p.pid); });   // the person who joins calls everyone else
      sessionStorage.setItem("mtg:" + id, "1");
      startLocalWatch(); setPhase("in"); pushState();
    });
    s.on("connect", doJoin);
    s.on("disconnect", () => setNet("reconnecting"));
    s.on("connect_error", (e) => { if (e.message === "auth") finish("Your session has ended. Please sign in again."); else setNet("reconnecting"); });
    s.on("signal", onSignal);
    s.on("peer:joined", ({ peer, rejoin }) => { setPeers((p) => ({ ...p, [peer.pid]: peer })); if (rejoin) closePeer(peer.pid); else say(`${peer.name} joined`); });
    s.on("peer:left", ({ pid }) => { const n = peersRef.current[pid]?.name; closePeer(pid); setPeers((p) => { const { [pid]: _x, ...r } = p; return r; }); setPinned((x) => (x === pid ? null : x)); if (n) say(`${n} left`); });
    s.on("peer:reconnecting", ({ pid }) => setPeers((p) => (p[pid] ? { ...p, [pid]: { ...p[pid], connected: false } } : p)));
    s.on("room:update", (snap) => {
      setPeers((prev) => Object.fromEntries(snap.peers.filter((x) => x.pid !== myId).map((x) => [x.pid, { ...prev[x.pid], ...x }])));
      setSettings(snap.settings);
      const mine = snap.peers.find((x) => x.pid === myId); if (mine) setMe(mine);
    });
    s.on("peer:state", ({ pid, ...st }) => { if (pid === myId) setMe((m) => m && { ...m, ...st }); else setPeers((p) => (p[pid] ? { ...p, [pid]: { ...p[pid], ...st } } : p)); if (st.sharing) setPinned(pid === myId ? null : pid); });
    s.on("peer:hand", ({ pid, up }) => { if (pid === myId) patch({ hand: up }); else if (up) { setNote("A participant raised a hand"); setTimeout(() => setNote(""), 4000); } setPeers((p) => (p[pid] ? { ...p, [pid]: { ...p[pid], hand: up } } : p)); });
    s.on("chat:msg", (m) => {
      setMsgs((x) => [...x, m]);
      if (REACT.includes(m.text)) { const k = m.id + "-" + Math.random(); setFloats((f) => [...f.slice(-14), { k, e: m.text, x: 8 + Math.random() * 70 }]); setTimeout(() => setFloats((f) => f.filter((z) => z.k !== k)), 3400); return; }
      if (panelRef.current !== "chat") setUnread((u) => u + 1);
    });
    s.on("chat:file", (m) => {
      const url = URL.createObjectURL(new Blob([m.file.data], { type: m.file.type }));
      setMsgs((x) => [...x, { id: m.id, from: m.from, name: m.name, ts: m.ts, file: { ...m.file, url, data: undefined } }]);
      if (panelRef.current !== "chat") setUnread((u) => u + 1);
    });
    s.on("mod:mute", () => { if (L.current.audio) L.current.audio.enabled = false; patch({ mic: false }); pushState(); say("The host muted you. You can unmute yourself."); });
    s.on("denied", ({ what }) => { if (what === "share") { stopShare(); say("The host has not allowed you to share your screen"); } });
    s.on("rec:state", ({ on, by }) => say(on ? `${by} started recording this meeting` : "Recording stopped"));
    s.on("removed", () => finish("The host removed you from this meeting."));
    s.on("replaced", () => finish("This meeting was opened in another tab or device, so it was closed here."));
    s.on("meeting:ended", () => finish("The host ended the meeting for everyone."));
  };

  const join = async () => {
    setMsg(""); passRef.current = passcode; setPhase("joining"); joinedOnce.current = false;
    try {
      const cfg = await api("/meetings/ice"); iceRef.current = cfg.iceServers;
      if (!L.current.audio && !L.current.video) await startMedia();
      connectSocket();
    } catch (e) { setMsg(e.message); setPhase("prejoin"); }
  };

  useEffect(() => {
    if (!user) return;
    api("/meetings/" + id).then(async (i) => {
      setInfo(i);
      if (sessionStorage.getItem("mtg:" + id)) { await startMedia(); join(); }   // browser refresh: go straight back in
      else { setPhase("prejoin"); startMedia(); }
    }).catch((e) => { setMsg(e.message); setPhase("ended"); });
    const resume = () => document.querySelectorAll("video").forEach((v) => v.play?.().catch(() => {}));
    window.addEventListener("click", resume);
    navigator.mediaDevices?.addEventListener?.("devicechange", refreshDevices);
    return () => { window.removeEventListener("click", resume); navigator.mediaDevices?.removeEventListener?.("devicechange", refreshDevices); cleanup(); };
  }, [user, id]);

  // ---------- chat, moderation, recording ----------
  const sendMsg = () => { const t = text.trim(); if (!t) return; sock().emit("chat:msg", { text: t }, (r) => r?.error && say(r.message)); setText(""); setEmoji(false); };
  const sendFile = async (e) => {
    const f = e.target.files[0]; e.target.value = "";
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) return say("Files can be up to 5 MB");
    sock().emit("chat:file", { name: f.name, type: f.type, size: f.size, data: await f.arrayBuffer() }, (r) => r?.error && say(r.message));
  };
  const emit = (ev, data) => sock()?.emit(ev, data);
  const canChat = me?.perms?.chat || mod;

  const startRecording = async () => {
    try {
      const W = 1280, H = 720, canvas = document.createElement("canvas"); canvas.width = W; canvas.height = H;
      const ctx = canvas.getContext("2d"), Ac = window.AudioContext || window.webkitAudioContext, ac = new Ac(), dest = ac.createMediaStreamDestination(), linked = new Set();
      const draw = () => {
        ctx.fillStyle = "#111"; ctx.fillRect(0, 0, W, H);
        const vids = [...document.querySelectorAll(".vt")], n = vids.length || 1, cols = Math.ceil(Math.sqrt(n)), rows = Math.ceil(n / cols), w = W / cols, h = H / rows;
        vids.forEach((tile, i) => {
          const v = tile.querySelector("video"), x = (i % cols) * w, y = Math.floor(i / cols) * h;
          if (v && !v.classList.contains("off") && v.videoWidth) { const r = Math.min(w / v.videoWidth, h / v.videoHeight); ctx.drawImage(v, x + (w - v.videoWidth * r) / 2, y + (h - v.videoHeight * r) / 2, v.videoWidth * r, v.videoHeight * r); }
          ctx.fillStyle = "#fff"; ctx.font = "20px Arial"; ctx.fillText(tile.querySelector(".vl span")?.textContent || "", x + 12, y + h - 12);
        });
      };
      const link = () => { [...pcs.current.values()].map((e) => e.stream).concat(L.current.audio ? [new MediaStream([L.current.audio])] : []).forEach((st) => { if (linked.has(st) || !st.getAudioTracks().length) return; linked.add(st); ac.createMediaStreamSource(st).connect(dest); }); };
      const timer = setInterval(() => { draw(); link(); }, 66);
      const mime = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find((m) => MediaRecorder.isTypeSupported(m));
      const rec = new MediaRecorder(new MediaStream([...canvas.captureStream(15).getVideoTracks(), ...dest.stream.getAudioTracks()]), { mimeType: mime }), chunks = [];
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = () => {
        clearInterval(timer); ac.close().catch(() => {});
        const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(chunks, { type: "video/webm" }));
        a.download = `meeting-${id}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.webm`; a.click();
        say("Recording saved to your device");
      };
      rec.start(1000); recRef.current = rec; setRecording(true); emit("rec", { on: true });
    } catch (e) { say("Recording is not supported in this browser"); }
  };
  function stopRecording(notify = true) {
    const r = recRef.current; recRef.current = null;
    if (r && r.state !== "inactive") r.stop();
    if (r) { setRecording(false); if (notify) emit("rec", { on: false }); }
  }

  const react = (e) => { sock()?.emit("chat:msg", { text: e }, (r) => r?.error && say(r.message)); setMenu(null); };
  const copyLink = () => { navigator.clipboard?.writeText(`${location.origin}/meeting/${id}`); say("Meeting link copied"); setMenu(null); };
  const joinOff = () => {   // join with microphone and camera off
    if (L.current.audio) L.current.audio.enabled = false;
    if (L.current.video) { L.current.video.stop(); L.current.video = null; }
    patch({ mic: false, cam: false }); bump(); setMenu(null); join();
  };
  const leave = () => { emit("leave"); sessionStorage.removeItem("mtg:" + id); cleanup(); nav("/meeting"); };
  const endAll = () => confirm("End the meeting for everyone?") && emit("mod:end");

  // ---------- screens ----------
  if (!ready) return null;
  if (!user) return <Navigate to="/login" state={{ from: "/meeting/" + id }} replace />;
  if (phase === "check") return <p className="m">Checking the meeting…</p>;
  if (phase === "ended") return <div className="pan" style={{ maxWidth: 480, margin: "30px auto", textAlign: "center" }}><h2>Meeting closed</h2><p>{msg}</p><Link to="/meeting"><button className="red">Back to meetings</button></Link></div>;

  if (phase === "prejoin" || phase === "joining") {
    const people = info?.people || 0, camOn = ui.cam && !!localStream.getVideoTracks().length, busy = phase === "joining";
    return (
      <div className="mj">
        <header className="mj-top">
          <Link to="/meeting" className="mj-logo" aria-label="Back to meetings">
            <svg width="30" height="21" viewBox="0 0 30 21" aria-hidden="true"><rect width="30" height="21" rx="6" fill="#800000" /><path d="M12 6l8 4.5-8 4.5z" fill="#fff" /></svg>
            <span>Meeting</span>
          </Link>
          <div className="mj-user"><div><b>{user.email}</b></div><span className="av">{user.name?.[0]?.toUpperCase()}</span></div>
        </header>
        <main className="mj-main">
          <section>
            <div className={"mj-prev" + (speaking.me ? " sp" : "")}>
              <Preview stream={localStream} on={camOn} />
              <span className="mj-name">{user.name}</span>
              {!camOn && <div className="mj-off">Camera is off</div>}
              <div className="mj-ctl">
                <button className={"mj-rb" + (ui.mic ? "" : " off")} onClick={toggleMic} title={ui.mic ? "Turn off microphone" : "Turn on microphone"} aria-label="Microphone"><Icon n={ui.mic ? "mic" : "micoff"} /></button>
                <button className={"mj-rb" + (ui.cam ? "" : " off")} onClick={toggleCam} title={ui.cam ? "Turn off camera" : "Turn on camera"} aria-label="Camera"><Icon n={ui.cam ? "cam" : "camoff"} /></button>
              </div>
            </div>
            <div className="mj-pills">
              <label className="mj-pill"><Icon n="mic" size={18} /><select aria-label="Microphone" value={sel.mic} onChange={(e) => changeDevice("mic", e.target.value)}><option value="">Microphone (default)</option>{devs.mic.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || "Microphone"}</option>)}</select></label>
              <label className="mj-pill"><Icon n="speaker" size={18} /><select aria-label="Speaker" value={sel.out} onChange={(e) => changeDevice("out", e.target.value)}><option value="">Speaker (default)</option>{devs.out.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || "Speaker"}</option>)}</select></label>
              <label className="mj-pill"><Icon n="cam" size={18} /><select aria-label="Camera" value={sel.cam} onChange={(e) => changeDevice("cam", e.target.value)}><option value="">Camera (default)</option>{devs.cam.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || "Camera"}</option>)}</select></label>
            </div>
          </section>
          <section className="mj-right">
            <h1>Ready to join?</h1>
            <p className="mj-sub">{people ? `${people} ${people === 1 ? "person is" : "people are"} in this meeting` : "No one else is here"}</p>
            {(mediaErr.audio || mediaErr.video) && <div className="bn w" style={{ marginBottom: 14, maxWidth: 403 }}>{mediaErr.video || mediaErr.audio} You can still join and listen. <button onClick={startMedia}>Retry</button></div>}
            <div className="mj-card">
              <Icon n="share" size={22} />
              <div><b>Share the meeting link</b><span className="m">Room {id}</span></div>
              <button onClick={copyLink}>Copy</button>
            </div>
            {info?.needsPasscode && <input className="ci mj-pass" value={passcode} onChange={(e) => setPasscode(e.target.value)} placeholder="Meeting passcode" aria-label="Meeting passcode" />}
            {msg && <div className="er" role="alert">{msg}</div>}
            <button className="mj-join" disabled={busy || (info?.needsPasscode && !passcode)} onClick={join}>{busy ? "Joining…" : "Join now"}</button>
            <div className="mj-other">
              <button className="mj-oth" onClick={() => setMenu(menu === "join" ? null : "join")} aria-expanded={menu === "join"}>Other ways to join <Icon n="down" size={18} /></button>
              {menu === "join" && <div className="mj-pop">
                <button disabled={busy || (info?.needsPasscode && !passcode)} onClick={joinOff}><Icon n="micoff" size={18} /> Join with microphone and camera off</button>
                <button onClick={copyLink}><Icon n="share" size={18} /> Copy meeting link</button>
              </div>}
            </div>
            <p className="m mj-lock"><Icon n="lock" size={14} /> Audio and video go directly between participants and are encrypted (DTLS-SRTP).</p>
          </section>
        </main>
      </div>
    );
  }

  // in the call
  const list = [{ pid: myId, name: user.name, local: true, p: { ...me, mic: ui.mic && !!L.current.audio, cam: !!videoTrack(), sharing: ui.sharing, hand: ui.hand, connected: true } },
    ...Object.values(peers).map((p) => ({ pid: p.pid, name: p.name, p }))];
  const pinId = pinned && list.some((x) => x.pid === pinned) ? pinned : null;
  const tileOf = (x) => <Tile key={x.pid} name={x.name} local={x.local} p={x.p} stream={x.local ? localStream : streams[x.pid]} speaking={!!speaking[x.local ? "me" : x.pid]} quality={quality[x.pid]} pinned={pinId === x.pid} sink={sel.out} onPin={() => setPinned(pinId === x.pid ? null : x.pid)} />;
  const cols = list.length <= 1 ? 1 : list.length <= 4 ? 2 : list.length <= 9 ? 3 : 4;
  const elapsed = Math.max(0, Math.floor((now + timeRef.current.offset - timeRef.current.start) / 1000));
  const open = (n) => { setPanel(panel === n ? null : n); if (n === "chat") setUnread(0); };
  const touch = typeof matchMedia !== "undefined" && matchMedia("(pointer:coarse)").matches;

  const clock = new Date(now).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }).toUpperCase();
  const devMenu = (kind, label, list, cur) => (
    <div className="mr-pop" role="menu">
      <h4>{label}</h4>
      {list.map((d, i) => <button key={d.deviceId || i} role="menuitemradio" aria-checked={cur === d.deviceId || (!cur && i === 0)} onClick={() => { changeDevice(kind, d.deviceId); setMenu(null); }}><span className="ck">{(cur === d.deviceId || (!cur && i === 0)) && <Icon n="check" size={18} />}</span>{d.label || label}</button>)}
      {!list.length && <p className="m" style={{ margin: "6px 16px" }}>No device found</p>}
      {kind === "mic" && devs.out.length > 0 && <><h4>Speaker</h4>{devs.out.map((d, i) => <button key={d.deviceId || i} role="menuitemradio" aria-checked={sel.out === d.deviceId || (!sel.out && i === 0)} onClick={() => { changeDevice("out", d.deviceId); setMenu(null); }}><span className="ck">{(sel.out === d.deviceId || (!sel.out && i === 0)) && <Icon n="check" size={18} />}</span>{d.label || "Speaker"}</button>)}</>}
    </div>
  );

  return (
    <div className={"mr" + (panel ? " pn" : "")}>
      {menu && menu !== "react" && <div className="mr-back" onClick={() => setMenu(null)} />}
      <div className="mr-top">
        <div className="mr-info">
          <span>{clock}</span><i />
          <span>{id}</span>
          <button className="mr-i" onClick={copyLink} title="Copy meeting link" aria-label="Copy meeting link"><Icon n="info" size={18} /></button>
          <span className="m">⏱ {fmt(elapsed)}</span>
          {settings.locked && <span className="tag">🔒 Locked</span>}{settings.recording && <span className="bad">● Recording</span>}
        </div>
        <div className="mr-right">
          <button className="mr-pill" onClick={() => open("people")} title="People" aria-label={`People (${list.length})`}><span className="av sm">{user.name?.[0]?.toUpperCase()}</span><b>{list.length}</b></button>
          <button className="mr-i round" onClick={copyLink} title="Copy meeting link" aria-label="Copy meeting link"><Icon n="share" size={20} /></button>
        </div>
      </div>

      <div className="mr-notes">
        {net === "reconnecting" && <div className="bn w">Connection lost. Trying to reconnect…</div>}
        {ui.paused && <div className="bn w">Weak network: video is paused to keep the audio clear.</div>}
        {(mediaErr.audio || mediaErr.video) && !L.current.audio && <div className="bn w">{mediaErr.audio || mediaErr.video} <button onClick={async () => { await startMedia(); pushState(); }}>Retry</button></div>}
      </div>

      <div className="mr-stage">
        {pinId ? (
          <div className="pinwrap">{tileOf(list.find((x) => x.pid === pinId))}<div className="strip">{list.filter((x) => x.pid !== pinId).map(tileOf)}</div></div>
        ) : <div className="grid2" style={{ gridTemplateColumns: `repeat(${cols},minmax(0,1fr))` }}>{list.map(tileOf)}</div>}
      </div>

      {note && <div className="mr-note" role="status"><i>✋</i> {note}</div>}
      <div className="mr-floats" aria-hidden="true">{floats.map((f) => <span key={f.k} style={{ left: f.x + "%" }}>{f.e}</span>)}</div>

      <div className={"mr-dock" + (menu === "react" ? " open" : "")}>
        {menu === "react" && <div className="mr-react" role="menu" aria-label="Send a reaction">{REACT.map((e) => <button key={e} onClick={() => react(e)} aria-label={"React " + e}>{e}</button>)}</div>}
        <div className="mr-bar">
          <div className="mr-split">
            <button className={"mr-caret" + (ui.mic ? "" : " off")} onClick={() => setMenu(menu === "mic" ? null : "mic")} aria-label="Microphone settings" aria-haspopup="menu"><Icon n="up" size={18} /></button>
            <button className={"mr-main" + (ui.mic ? "" : " off")} onClick={toggleMic} title={ui.mic ? "Turn off microphone" : "Turn on microphone"} aria-label="Microphone"><Icon n={ui.mic ? "mic" : "micoff"} /></button>
            {menu === "mic" && devMenu("mic", "Microphone", devs.mic, sel.mic)}
          </div>
          <div className="mr-split">
            <button className={"mr-caret" + (ui.cam && !ui.paused ? "" : " off")} onClick={() => setMenu(menu === "cam" ? null : "cam")} aria-label="Camera settings" aria-haspopup="menu"><Icon n="up" size={18} /></button>
            <button className={"mr-main" + (ui.cam && !ui.paused ? "" : " off")} onClick={toggleCam} title={ui.cam ? "Turn off camera" : "Turn on camera"} aria-label="Camera"><Icon n={ui.cam ? "cam" : "camoff"} /></button>
            {menu === "cam" && devMenu("cam", "Camera", devs.cam, sel.cam)}
          </div>
          <button className={"mr-btn" + (ui.sharing ? " on" : "")} onClick={toggleShare} title="Present now" aria-label="Present now"><Icon n="screen" /></button>
          <button className={"mr-btn" + (menu === "react" ? " on" : "")} onClick={() => setMenu(menu === "react" ? null : "react")} title="Send a reaction" aria-label="Send a reaction"><Icon n="smile" /></button>
          <button className={"mr-btn" + (ui.hand ? " on hand-on" : "")} onClick={() => emit("hand", { up: !ui.hand })} title={ui.hand ? "Lower hand" : "Raise hand"} aria-label="Raise hand"><Icon n="hand" /></button>
          <div className="mr-split">
            <button className={"mr-btn" + (menu === "more" ? " on" : "")} onClick={() => setMenu(menu === "more" ? null : "more")} title="More options" aria-label="More options" aria-haspopup="menu"><Icon n="more" /></button>
            {menu === "more" && (
              <div className="mr-pop mid" role="menu">
                {(touch || devs.cam.length > 1) && <button onClick={() => { flip(); setMenu(null); }}><Icon n="flip" size={18} /> Switch camera</button>}
                {me?.role === "host" && <button onClick={() => { setMenu(null); recording ? stopRecording() : startRecording(); }}><Icon n="rec" size={18} /> {recording ? "Stop recording" : "Record meeting"}</button>}
                <button className="mob" onClick={() => { setMenu(null); open("chat"); }}><Icon n="chat" size={18} /> Chat</button>
                <button className="mob" onClick={() => { setMenu(null); open("people"); }}><Icon n="people" size={18} /> People</button>
                <button onClick={() => { setMenu(null); setShowSet(true); }}><Icon n="Settings" size={18} /> Call settings</button>
                <button onClick={copyLink}><Icon n="share" size={18} /> Copy meeting link</button>
                {me?.role === "host" && <button className="dng" onClick={() => { setMenu(null); endAll(); }}><Icon n="leave" size={18} /> End meeting for all</button>}
              </div>)}
          </div>
          <button className="mr-end" onClick={leave} title="Leave call" aria-label="Leave call"><Icon n="leave" /></button>
        </div>
      </div>

      <div className="mr-corner">
        <button className={"mr-i" + (panel === "chat" ? " on" : "")} onClick={() => open("chat")} title="Chat with everyone" aria-label="Chat with everyone">{unread > 0 && <span className="bd">{unread}</span>}<Icon n="chat" size={22} /></button>
        <button className={"mr-i" + (panel === "people" ? " on" : "")} onClick={() => open("people")} title="People" aria-label="People"><Icon n="people" size={22} /></button>
        {mod && <button className="mr-i" onClick={() => setPanel("people")} title="Host controls" aria-label="Host controls"><Icon n="lock" size={22} /></button>}
      </div>

      {panel === "people" && (
        <div className="pan side mr-side">
          <div className="mr-sh"><b>People ({list.length}) · max {info?.max || 8}</b><button className="mr-i" onClick={() => setPanel(null)} aria-label="Close"><Icon n="close" size={20} /></button></div>
          {mod && (
            <div className="rs" style={{ margin: "8px 0" }}>
              <label className="tg"><input type="checkbox" checked={settings.locked} onChange={(e) => emit("mod:lock", { locked: e.target.checked })} /> Lock meeting (no new people)</label>
              <label className="tg"><input type="checkbox" checked={settings.defaults.share} onChange={(e) => emit("mod:perm", { pid: null, share: e.target.checked })} /> Everyone can share screen</label>
              <label className="tg"><input type="checkbox" checked={settings.defaults.chat} onChange={(e) => emit("mod:perm", { pid: null, chat: e.target.checked })} /> Everyone can chat</label>
              <div className="row"><button onClick={() => emit("mod:mute-all")}>Mute all</button><button onClick={() => emit("mod:lower-hands")}>Lower hands</button></div>
            </div>)}
          {list.map(({ pid, name, p, local }) => (
            <div key={pid} className="pp">
              <span style={{ flex: 1 }}>{name}{local ? " (You)" : ""} {p.role === "host" && <span className="tag">Host</span>}{p.role === "cohost" && <span className="tag">Co-host</span>} {p.hand && "✋"}</span>
              <Icon n={p.mic ? "mic" : "micoff"} /><Icon n={p.cam ? "cam" : "camoff"} />
              {mod && !local && (me.role === "host" || p.role === "guest") && p.role !== "host" && <>
                {p.mic && <button onClick={() => emit("mod:mute", { pid })}>Mute</button>}
                <button onClick={() => confirm(`Remove ${name}?`) && emit("mod:remove", { pid })}>Remove</button>
                {me.role === "host" && <button onClick={() => emit("mod:cohost", { pid, on: p.role !== "cohost" })}>{p.role === "cohost" ? "Remove co-host" : "Make co-host"}</button>}
                {p.role === "guest" && <><button onClick={() => emit("mod:perm", { pid, share: !p.perms?.share })}>Share {p.perms?.share ? "✓" : "✗"}</button><button onClick={() => emit("mod:perm", { pid, chat: !p.perms?.chat })}>Chat {p.perms?.chat ? "✓" : "✗"}</button></>}
              </>}
            </div>))}
        </div>)}

      {panel === "chat" && (
        <div className="pan side mr-side">
          <div className="mr-sh"><b>In-call chat</b><button className="mr-i" onClick={() => setPanel(null)} aria-label="Close"><Icon n="close" size={20} /></button></div>
          <div className="msgs">
            {!msgs.length && <p className="m">No messages yet.</p>}
            {msgs.map((m) => (
              <div key={m.id} className="msg"><b>{m.from === myId ? "You" : m.name}</b> <span className="m">{new Date(m.ts).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}</span>
                {m.text && <div style={{ whiteSpace: "pre-wrap" }}>{m.text}</div>}
                {m.file && (m.file.type.startsWith("image/") ? <a href={m.file.url} download={m.file.name}><img src={m.file.url} alt={m.file.name} style={{ maxWidth: "100%", borderRadius: 8, marginTop: 4 }} /></a>
                  : <div><a href={m.file.url} download={m.file.name} style={{ color: "#065fd4" }}>📎 {m.file.name}</a> <span className="m">({bytes(m.file.size)})</span></div>)}
              </div>))}
          </div>
          {emoji && <div className="emo">{EMOJIS.map((e) => <button key={e} onClick={() => setText(text + e)}>{e}</button>)}</div>}
          {canChat ? (
            <div className="row" style={{ flexWrap: "nowrap" }}>
              <button className="ic" onClick={() => setEmoji(!emoji)} title="Emoji"><Icon n="smile" /></button>
              <label className="ic" style={{ cursor: "pointer", background: "var(--s)", display: "grid", placeItems: "center", borderRadius: "50%" }} title="Share a file (up to 5 MB)"><Icon n="clip" /><input type="file" hidden onChange={sendFile} /></label>
              <input className="ci" style={{ flex: 1, minWidth: 0 }} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && sendMsg()} placeholder="Message everyone" maxLength={1000} />
              <button className="ic red" onClick={sendMsg} title="Send"><Icon n="send" /></button>
            </div>) : <p className="m">The host turned chat off for you.</p>}
        </div>)}

      {showSet && (
        <div className="mdl" onClick={() => setShowSet(false)}>
          <div className="pan" onClick={(e) => e.stopPropagation()}>
            <h2>Call settings</h2>
            <label className="tg"><input type="checkbox" checked={ui.noise} onChange={(e) => setNoise(e.target.checked)} /> Background noise suppression and echo cancellation</label>
            <label className="tg"><input type="checkbox" checked={ui.dataSaver} onChange={(e) => { patch({ dataSaver: e.target.checked }); pcs.current.forEach(applyLevel); }} /> Data saver (lower video quality)</label>
            <label className="tg"><input type="checkbox" checked={ui.audioOnly} onChange={(e) => { patch({ audioOnly: e.target.checked }); syncAllVideo(); pushState(); }} /> Audio only (turn video off for everyone)</label>
            <div className="col" style={{ display: "grid", gap: 8, margin: "8px 0" }}>
              <select value={sel.mic} onChange={(e) => changeDevice("mic", e.target.value)}><option value="">Default microphone</option>{devs.mic.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || "Microphone"}</option>)}</select>
              <select value={sel.cam} onChange={(e) => changeDevice("cam", e.target.value)}><option value="">Default camera</option>{devs.cam.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || "Camera"}</option>)}</select>
              {devs.out.length > 0 && <select value={sel.out} onChange={(e) => changeDevice("out", e.target.value)}><option value="">Default speaker</option>{devs.out.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || "Speaker"}</option>)}</select>}
            </div>
            <p className="m" style={{ display: "flex", gap: 6, alignItems: "flex-start" }}><Icon n="lock" size={14} /> Calls are connected browser to browser and encrypted. Chat travels through the server over a secure connection.</p>
            <button className="red" onClick={() => setShowSet(false)}>Done</button>
          </div>
        </div>)}
    </div>
  );
}
