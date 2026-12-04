
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, url, upload } from "../api.js";
import { useApp } from "../context.jsx";
import { Icon } from "../icons.jsx";
import { fmt, ago, views, parseVtt, cueAt } from "../util.js";
import { Thumb, Avatar, ErrorBox, CATEGORIES } from "../components/Bits.jsx";
import { SubscribeButton } from "./Channel.jsx";
import Comments from "../components/Comments.jsx";

const RATES = [0.5, 1, 1.25, 1.5, 2];
const COMPLETE = 0.9; // mark as completed after 90% watched
const COUNTDOWN = 5;  // autoplay countdown seconds
// Languages a viewer can translate the subtitles into (same list as the server)
const TR = [["en", "English"], ["ta", "Tamil"], ["hi", "Hindi"], ["te", "Telugu"], ["ml", "Malayalam"], ["kn", "Kannada"], ["bn", "Bengali"], ["mr", "Marathi"], ["gu", "Gujarati"], ["pa", "Punjabi"], ["ur", "Urdu"], ["fr", "French"], ["es", "Spanish"], ["de", "German"], ["ar", "Arabic"], ["ja", "Japanese"], ["zh-CN", "Chinese"], ["ru", "Russian"]];
const trName = (c) => (TR.find((x) => x[0] === c) || [])[1] || c;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function Player({ v, next, onNext, setTheater }) {
  const { user, say } = useApp();
  const vid = useRef(), wrap = useRef(), pv = useRef(), cv = useRef(), hideT = useRef(), last = useRef({ t: 0, d: 0 });
  const [S, set] = useState({ play: false, t: 0, dur: 0, buf: 0, vol: 1, muted: false, rate: 1, show: true, wait: true, err: false, limit: false });
  const [count, setCount] = useState(null);
  const [hv, setHv] = useState(null);
  const up = (p) => set((s) => ({ ...s, ...p }));
  const tk = localStorage.getItem("token");
  const [errMsg, setErrMsg] = useState(""), [tries, setTries] = useState(0);
  const [want, setWant] = useState(0), [menu, setMenu] = useState("");          // want: 0 = Auto (best the plan allows), else a height such as 480
  const resume = useRef(null);
  const qs = [tk && `t=${tk}`, want && `q=${want}`, tries && `r=${tries}`].filter(Boolean).join("&");
  const src = url(`/videos/${v._id}/stream`) + (qs ? "?" + qs : "");
  const quals = v.qualities || [];
  const autoH = Math.max(0, ...quals.filter((q) => !q.locked).map((q) => q.height));
  const pickQuality = (q) => {
    if (q && q.locked) { say(`${q.label} needs a higher plan. Open Plans to upgrade.`); return; }
    const x = vid.current;
    if (x) resume.current = { t: x.currentTime, play: !x.paused };            // keep position and play state while the file changes
    up({ wait: true, err: false }); setWant(q ? q.height : 0); setMenu("");
  };

  // The browser only says "error". Ask the server again so the user is told the real reason.
  const diagnose = async () => {
    up({ err: true, wait: false }); setErrMsg("");
    const code = vid.current?.error?.code;
    try {
      const r = await fetch(src, { headers: { Range: "bytes=0-0" } });
      if (!r.ok) { const j = await r.json().catch(() => ({})); return setErrMsg(j.message || `The server answered with error ${r.status}.`); }
      setErrMsg(code === 3 || code === 4 ? "This file cannot be played. Upload an MP4 (H.264 + AAC)." : "The video stopped loading. Check your connection and try again.");
    } catch { setErrMsg("Cannot reach the server. Check your connection and try again."); }
  };
  const retry = () => { up({ err: false, wait: true }); setErrMsg(""); setTries((t) => t + 1); };
  const key = "pos_" + v._id;

  const save = useCallback((watched = 0) => {
    const { t, d } = last.current;
    if (!d) return;
    localStorage.setItem(key, Math.floor(t));
    if (user) api(`/videos/${v._id}/progress`, { method: "PUT", body: { position: t, completed: t / d >= COMPLETE, watched: typeof watched === "number" ? watched : 0 } })
      .then((r) => { if (r.limitReached) { vid.current?.pause(); up({ limit: true }); } }).catch(() => {});
  }, [user, v._id, key]);

  // Save progress every 5 seconds while playing, and when leaving the page
  useEffect(() => { if (!S.play) return; const i = setInterval(() => save(5), 5000); return () => clearInterval(i); }, [S.play, save]);
  useEffect(() => save, [save]);

  // Resume from the last watched position
  const onMeta = async () => {
    const x = vid.current;
    up({ dur: x.duration, wait: false });
    if (resume.current) { const r = resume.current; resume.current = null; x.currentTime = Math.min(r.t, x.duration - 0.5); if (r.play) x.play().catch(() => {}); return; }   // quality switch
    let p = +localStorage.getItem(key) || 0;
    if (user) { try { p = (await api(`/videos/${v._id}/progress`)).position || p; } catch {} }
    if (p > 3 && p < x.duration - 3) { x.currentTime = p; say("Resumed from " + fmt(p)); }
  };

  const toggle = () => { const x = vid.current; x.paused ? x.play().catch(() => {}) : x.pause(); };
  const seek = (d) => { const x = vid.current; x.currentTime = Math.max(0, Math.min(x.duration || 0, x.currentTime + d)); };
  const setVol = (n) => { const x = vid.current; x.volume = n; x.muted = n === 0; up({ vol: n, muted: n === 0 }); };
  const mute = () => { const x = vid.current; x.muted = !x.muted; up({ muted: x.muted }); };
  const rate = (r) => { vid.current.playbackRate = r; up({ rate: r }); };
  const full = () => (document.fullscreenElement ? document.exitFullscreen() : wrap.current.requestFullscreen());
  const pip = async () => {
    const el = vid.current; if (!el) return;
    try {
      if (document.pictureInPictureElement) return await document.exitPictureInPicture();
      if (el.readyState < 1) return say("Wait for the video to load");
      if (document.pictureInPictureEnabled && el.requestPictureInPicture) await el.requestPictureInPicture();
      else if (el.webkitSetPresentationMode) el.webkitSetPresentationMode(el.webkitPresentationMode === "picture-in-picture" ? "inline" : "picture-in-picture");
      else say("Picture-in-Picture is not supported in this browser");
    } catch (e) { say(e?.name === "NotAllowedError" ? "Tap the video once, then try again" : "Picture-in-Picture is not available for this video"); }
  };
  // ---------- Subtitles (CC) ----------
  // Lines come from the server (uploaded .srt/.vtt, or made automatically from the audio) and can be translated.
  // They are drawn on top of the video like normal subtitles. In Picture-in-Picture they are given to the browser as a real caption track.
  const [tracks, setTracks] = useState(v.captions || []);
  const [cap, setCap] = useState(() => ({ on: false, src: localStorage.getItem("cc_src") || "", to: localStorage.getItem("cc_to") || "", status: "idle" }));   // status: idle | loading | making | ready | error
  const [cues, setCues] = useState([]);
  const [inPip, setInPip] = useState(false);
  const alive = useRef(true), reqId = useRef(0), nat = useRef(null);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { setTracks(v.captions || []); }, [v.captions]);

  const loadCues = async (src, to) => {
    const id = ++reqId.current;
    setCap((c) => ({ ...c, on: true, src, to, status: "loading" }));
    try {
      const r = await fetch(url(`/videos/${v._id}/captions/${encodeURIComponent(src)}.vtt` + (to ? `?to=${encodeURIComponent(to)}` : "")), { headers: tk ? { Authorization: "Bearer " + tk } : {} });
      if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.message || "Subtitles could not be loaded"); }
      const list = parseVtt(await r.text());
      if (id !== reqId.current || !alive.current) return;
      if (!list.length) throw new Error("These subtitles have no lines");
      setCues(list); setCap((c) => ({ ...c, status: "ready" }));
    } catch (e) {
      if (id !== reqId.current || !alive.current) return;
      setCues([]); setCap((c) => ({ ...c, status: "error" })); say(e.message);
    }
  };
  const remember = (src, to) => { localStorage.setItem("cc_src", src || ""); localStorage.setItem("cc_to", to || ""); localStorage.setItem("cc_on", "1"); };
  // Make subtitles from the audio (first viewer who asks; kept for everybody afterwards)
  const generate = async (to) => {
    if (!user) return say("Sign in to create subtitles for this video");
    setCap((c) => ({ ...c, on: true, to, status: "making" })); setMenu("");
    try {
      let r = await api(`/videos/${v._id}/captions-auto`, { method: "POST" });
      for (let i = 0; r.status !== "ready" && i < 150; i++) {
        await sleep(3000);
        if (!alive.current) return;
        r = await api(`/videos/${v._id}/captions-status`);
        if (r.status === "failed") throw new Error(r.error || "Subtitles could not be made for this video");
      }
      if (r.status !== "ready") throw new Error("Subtitles are taking long. Try again in a minute.");
      if (!alive.current) return;
      setTracks(r.captions || []); remember("auto", to); await loadCues("auto", to);
    } catch (e) { if (alive.current) { setCap((c) => ({ ...c, on: false, status: "error" })); say(e.message); } }
  };
  // Show subtitles in a track and language. src = track (lang code or "auto"), to = translate into this language ("" = as spoken)
  const showCC = (src, to = "") => {
    if (to && !user) { say("Sign in to translate subtitles"); to = ""; }
    remember(src, to); loadCues(src, to);
  };
  const offCC = () => { reqId.current++; setCap((c) => ({ ...c, on: false, status: "idle" })); localStorage.setItem("cc_on", ""); };
  // The CC button and the C key: on / off
  const cc = () => {
    if (cap.on) { offCC(); say("Subtitles off"); return; }
    if (!tracks.length) { generate(cap.to); say("Making subtitles…"); return; }
    showCC(tracks.some((t) => t.lang === cap.src) ? cap.src : tracks[0].lang, cap.to);
  };
  // Subtitle text for the current time (plain text, one line per row)
  const subLine = cap.on && cap.status === "ready" && !inPip ? cueAt(cues, S.t) : "";

  // Picture-in-Picture: the browser draws only the video there, so the lines are given to it as a real caption track
  useEffect(() => {
    const x = vid.current; if (!x) return;
    const on = () => setInPip(true), off = () => setInPip(false), wk = () => setInPip(x.webkitPresentationMode === "picture-in-picture");
    x.addEventListener("enterpictureinpicture", on); x.addEventListener("leavepictureinpicture", off); x.addEventListener("webkitpresentationmodechanged", wk);
    setInPip(document.pictureInPictureElement === x);
    return () => { x.removeEventListener("enterpictureinpicture", on); x.removeEventListener("leavepictureinpicture", off); x.removeEventListener("webkitpresentationmodechanged", wk); };
  }, [tries, want]);
  useEffect(() => {
    const x = vid.current; if (!x) return;
    if (!nat.current || nat.current.el !== x) nat.current = { el: x, tr: null };
    const n = nat.current;
    if (inPip && cap.on && cues.length && typeof VTTCue !== "undefined") {
      if (!n.tr) n.tr = x.addTextTrack("captions", "Subtitles", cap.to || "und");
      [...(n.tr.cues || [])].forEach((c) => n.tr.removeCue(c));
      cues.forEach((c) => { try { n.tr.addCue(new VTTCue(c.start, c.end, c.text)); } catch {} });
      n.tr.mode = "showing";
    } else if (n.tr) n.tr.mode = "disabled";
  }, [inPip, cap.on, cues, tries, want]);
  // Keep subtitles on for the next video when the viewer left them on (never makes new subtitles by itself)
  useEffect(() => {
    if (localStorage.getItem("cc_on") && tracks.length && !cap.on) showCC(tracks.some((t) => t.lang === cap.src) ? cap.src : tracks[0].lang, cap.to);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const ccLabel = !cap.on ? "Off" : (tracks.find((t) => t.lang === cap.src)?.label || "On") + (cap.to ? " → " + trName(cap.to) : "");

  // Keyboard shortcuts
  useEffect(() => {
    const h = (ev) => {
      if (/INPUT|TEXTAREA|SELECT/.test(ev.target.tagName) && ev.target.type !== "range") return;
      const x = vid.current, k = ev.key.toLowerCase();
      if (!x) return;
      let used = true;
      if (k === " " || k === "k") toggle();
      else if (k === "arrowright") seek(ev.shiftKey ? 10 : 5);
      else if (k === "arrowleft") seek(ev.shiftKey ? -10 : -5);
      else if (k === "l") seek(10);
      else if (k === "j") seek(-10);
      else if (k === "arrowup") setVol(Math.min(1, x.volume + 0.05));
      else if (k === "arrowdown") setVol(Math.max(0, x.volume - 0.05));
      else if (k === "m") mute();
      else if (k === "t") setTheater((a) => !a);
      else if (k === "f") full();
      else if (k === "p") pip();
      else if (k === "c") cc();
      else if (k === "n" && next) onNext();
      else if (k === ">") rate(RATES[Math.min(RATES.length - 1, RATES.indexOf(x.playbackRate) + 1)]);
      else if (k === "<") rate(RATES[Math.max(0, RATES.indexOf(x.playbackRate) - 1)]);
      else used = false;
      if (used) ev.preventDefault();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });

  // Autoplay countdown for the next video
  useEffect(() => {
    if (count == null) return;
    if (count === 0) { onNext(); return; }
    const i = setTimeout(() => setCount((c) => c - 1), 1000);
    return () => clearTimeout(i);
  }, [count]);

  // Timeline: seek, drag, hover preview
  const frac = (ev) => { const r = ev.currentTarget.getBoundingClientRect(); return Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)); };
  const hover = (ev) => { const f = frac(ev), t = f * S.dur; setHv({ f, t }); if (pv.current && S.dur) pv.current.currentTime = t; };
  const wake = () => {
    up({ show: true }); clearTimeout(hideT.current);
    hideT.current = setTimeout(() => vid.current && !vid.current.paused && up({ show: false }), 3000);
  };
  const shown = S.show || !S.play;
  const done = S.dur && S.t / S.dur >= COMPLETE;
  const h = vid.current?.videoHeight;

  return (
    <div ref={wrap} className={"vp" + (shown ? "" : " hidec")} onMouseMove={wake} onMouseLeave={() => vid.current && !vid.current.paused && up({ show: false })}>
      <video ref={vid} key={tries + ":" + want} src={src} preload="metadata" playsInline disablePictureInPicture={false} onClick={() => { if (menu) return setMenu(""); toggle(); }} onDoubleClick={full}
        onLoadedMetadata={onMeta}
        onTimeUpdate={(e) => { const x = e.target, b = x.buffered; last.current = { t: x.currentTime, d: x.duration }; up({ t: x.currentTime, buf: b.length ? b.end(b.length - 1) : 0 }); }}
        onPlay={() => { document.querySelectorAll("video").forEach((o) => o !== vid.current && o.pause()); up({ play: true }); setCount(null); }}
        onPause={() => { up({ play: false }); save(); }}
        onWaiting={() => up({ wait: true })} onPlaying={() => up({ wait: false })} onCanPlay={() => up({ wait: false })}
        onEnded={() => { up({ play: false }); save(); if (next) setCount(COUNTDOWN); }}
        onError={diagnose}>
      </video>
      {cap.on && (subLine || cap.status === "making" || cap.status === "loading") && <div className={"ccsub" + (shown ? " up" : "")} aria-live="off">
        {cap.status === "making" ? <span className="mk">Making subtitles… first time only, about a minute</span> : cap.status === "loading" ? <span className="mk">Loading subtitles…</span> : subLine.split("\n").map((l, i) => <span key={i}>{l}</span>)}
      </div>}
      <video ref={pv} src={src.replace(/([?&])q=\d+&?/, "$1")} muted preload="metadata" style={{ display: "none" }}
        onSeeked={() => { try { cv.current.getContext("2d").drawImage(pv.current, 0, 0, 160, 90); } catch {} }} />
      {S.limit && <div className="ov"><b>Daily watch limit reached</b><div>The Free plan allows 60 minutes a day.</div><div><Link to="/premium"><button className="red">View plans</button></Link></div></div>}
      {S.wait && !S.err && <div className="ov"><span className="spin" aria-label="Loading" /></div>}
      {S.err && <div className="ov" role="alert"><Icon n="alert" size={40} /><b>This video can’t be played</b><div style={{ maxWidth: 520 }}>{errMsg || "Checking what went wrong…"}</div><div><button className="red" onClick={retry}>Try again</button></div></div>}
      {count != null && next && <div className="ov"><b>Up next: {next.title}</b><div>Starting in {count}s</div><div><button className="red" onClick={onNext}>Play now</button> <button onClick={() => setCount(null)}>Cancel</button></div></div>}

      <div className={"vc" + (shown ? "" : " hide")}>
        <div className="tl" onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); vid.current.currentTime = frac(e) * S.dur; }}
          onPointerMove={(e) => { hover(e); if (e.buttons & 1) vid.current.currentTime = frac(e) * S.dur; }} onPointerLeave={() => setHv(null)}>
          <div className="tr" />
          <div className="bf" style={{ width: (S.dur ? (S.buf / S.dur) * 100 : 0) + "%" }} />
          <div className="pg" style={{ width: (S.dur ? (S.t / S.dur) * 100 : 0) + "%" }} />
          <div className="dot" style={{ left: (S.dur ? (S.t / S.dur) * 100 : 0) + "%" }} />
          <div className="pvw" style={{ left: (hv ? hv.f * 100 : 0) + "%", display: hv ? "block" : "none" }}>
            <canvas ref={cv} width="160" height="90" />{hv && fmt(hv.t)}
          </div>
        </div>
        <div className="vr">
          <button className="pb" onClick={toggle} aria-label="Play or pause"><Icon n={S.play ? "pause" : "play"} /></button>
          {next && <button className="pb" onClick={onNext} aria-label="Next video"><Icon n="next" /></button>}
          <button className="pb" onClick={() => seek(-10)} aria-label="Back 10 seconds"><Icon n="back10" /></button>
          <button className="pb" onClick={() => seek(10)} aria-label="Forward 10 seconds"><Icon n="fwd10" /></button>
          <button className="pb" onClick={mute} aria-label="Mute"><Icon n={S.muted || !S.vol ? "mute" : "vol"} /></button>
          <input type="range" min="0" max="1" step="0.01" value={S.muted ? 0 : S.vol} onChange={(e) => setVol(+e.target.value)} style={{ width: 80 }} aria-label="Volume" />
          <span className="tm" style={{ fontSize: 13, margin: "0 8px" }}>{fmt(S.t)} / {fmt(S.dur)}<span className="rem"> · -{fmt(S.dur - S.t)}</span></span>
          {done && <span className="m" style={{ color: "#8f8", display: "inline-flex", alignItems: "center", gap: 4 }}><Icon n="check" size={14} /> Completed</span>}
          <span style={{ flex: 1 }} />
          {h > 0 && <span className="qbadge" title="Current video quality">{h}p{h >= 720 && <sup>HD</sup>}</span>}
          <span style={{ position: "relative" }}>
            <button className="pb" onClick={(e) => { e.stopPropagation(); setMenu(menu ? "" : "main"); }} aria-label="Settings" aria-haspopup="menu" aria-expanded={!!menu}><Icon n="Settings" /></button>
            {menu && <div className="pmenu" role="menu" onClick={(e) => e.stopPropagation()}>
              {menu === "main" && <>
                <button role="menuitem" onClick={() => setMenu("quality")}><span>Quality</span><span className="m2">{want ? `${want}p` : autoH ? `Auto (${autoH}p)` : "Auto"} ›</span></button>
                <button role="menuitem" onClick={() => setMenu("cc")}><span>Subtitles / CC</span><span className="m2">{ccLabel} ›</span></button>
                <button role="menuitem" onClick={() => setMenu("speed")}><span>Playback speed</span><span className="m2">{S.rate === 1 ? "Normal" : S.rate + "×"} ›</span></button>
              </>}
              {menu === "quality" && <>
                <button className="back" onClick={() => setMenu("main")}>‹ Quality</button>
                {[...quals].reverse().map((q) => <button key={q.height} role="menuitemradio" aria-checked={want === q.height} onClick={() => pickQuality(q)}><span>{want === q.height ? "✓ " : ""}{q.label}{q.height >= 720 ? " HD" : ""}</span>{q.locked && <span className="m2"><Icon n="lock" size={14} /> Plan</span>}</button>)}
                <button role="menuitemradio" aria-checked={!want} onClick={() => pickQuality(null)}><span>{!want ? "✓ " : ""}Auto{autoH ? ` (${autoH}p)` : ""}</span></button>
                {quals.length <= 1 && <div className="m2" style={{ padding: "6px 14px", whiteSpace: "normal", maxWidth: 220 }}>Only the uploaded quality exists for this video.</div>}
              </>}
              {menu === "cc" && <>
                <button className="back" onClick={() => setMenu("main")}>‹ Subtitles / CC</button>
                <button role="menuitemradio" aria-checked={!cap.on} onClick={() => { offCC(); setMenu(""); }}><span>{!cap.on ? "✓ " : ""}Off</span></button>
                {tracks.map((t) => <button key={t.lang} role="menuitemradio" aria-checked={cap.on && cap.src === t.lang} onClick={() => { showCC(t.lang, cap.to); setMenu(""); }}><span>{cap.on && cap.src === t.lang ? "✓ " : ""}{t.label}</span></button>)}
                {!tracks.length && <button role="menuitem" onClick={() => generate(cap.to)}><span>Make subtitles automatically</span></button>}
                <button role="menuitem" onClick={() => setMenu("ccto")}><span>Translate</span><span className="m2">{cap.to ? trName(cap.to) : "Off"} ›</span></button>
              </>}
              {menu === "ccto" && <>
                <button className="back" onClick={() => setMenu("cc")}>‹ Translate subtitles</button>
                <button role="menuitemradio" aria-checked={!cap.to} onClick={() => { if (cap.on && tracks.length) showCC(cap.src, ""); else setCap((c) => ({ ...c, to: "" })); remember(cap.src, ""); setMenu(""); }}><span>{!cap.to ? "✓ " : ""}As spoken</span></button>
                {TR.map(([c, n]) => <button key={c} role="menuitemradio" aria-checked={cap.to === c} onClick={() => { if (!user) { say("Sign in to translate subtitles"); return; } if (!tracks.length) { generate(c); return; } showCC(tracks.some((t) => t.lang === cap.src) ? cap.src : tracks[0].lang, c); setMenu(""); }}><span>{cap.to === c ? "✓ " : ""}{n}</span></button>)}
              </>}
              {menu === "speed" && <>
                <button className="back" onClick={() => setMenu("main")}>‹ Playback speed</button>
                {RATES.map((r) => <button key={r} role="menuitemradio" aria-checked={S.rate === r} onClick={() => { rate(r); setMenu(""); }}><span>{S.rate === r ? "✓ " : ""}{r === 1 ? "Normal" : r + "×"}</span></button>)}
              </>}
            </div>}
          </span>
          <button className={"pb" + (cap.on ? " ccon" : "")} onClick={cc} aria-label="Subtitles" aria-pressed={cap.on} title="Subtitles (c)"><Icon n="cc" /></button>
          <button className="pb" onClick={pip} aria-label="Picture in picture"><Icon n="pip" /></button>
          <button className="pb" onClick={() => setTheater((a) => !a)} aria-label="Theater mode"><Icon n="theater" /></button>
          <button className="pb" onClick={full} aria-label="Full screen"><Icon n="full" /></button>
        </div>
      </div>
    </div>
  );
}

function Gate({ acc }) {
  const t = acc.reason === "premium" ? ["crown", "This is a premium video", "Premium videos are available on Bronze, Silver and Gold plans."]
    : acc.reason === "missing" ? ["alert", "This video is unavailable", "The video file is missing on the server. The owner needs to upload it again."]
    : ["lock", "Daily watch limit reached", `The Free plan allows ${acc.limit} minutes a day. Come back tomorrow or upgrade for unlimited watching.`];
  return (
    <div className="gate">
      <div style={{ display: "grid", placeItems: "center" }}><Icon n={t[0]} size={44} /></div>
      <b style={{ fontSize: 20 }}>{t[1]}</b>
      <div className="m">{t[2]}</div>
      {acc.reason !== "missing" && <div><Link to="/premium"><button className="red">View plans</button></Link></div>}
    </div>
  );
}

// Links and #hashtags inside descriptions (only http/https links, opened safely)
function Linkify({ text }) {
  return text.split(/(https?:\/\/[^\s<>"']+|#[\p{L}\p{N}_]{2,40})/gu).map((p, i) =>
    /^https?:\/\//.test(p) ? <a key={i} href={p} target="_blank" rel="noopener noreferrer nofollow" onClick={(e) => e.stopPropagation()}>{p}</a>
      : p.startsWith("#") && p.length > 2 ? <Link key={i} to={`/?q=${encodeURIComponent(p)}`} onClick={(e) => e.stopPropagation()}>{p}</Link> : p);
}

const compact = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? (n / 1e3).toFixed(1) + "K" : String(n));

function EditModal({ v, onClose, onSaved }) {
  const { say } = useApp();
  const [f, setF] = useState({ title: v.title, description: v.description || "", category: v.category || "Other", premium: !!v.premium });
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const save = async (e) => {
    e.preventDefault(); setBusy(true); setErr("");
    try { const n = await api(`/videos/${v._id}`, { method: "PUT", body: f }); onSaved(n); say("Video updated"); onClose(); } catch (x) { setErr(x.message); setBusy(false); }
  };
  return (
    <div className="mdl" onClick={onClose}><form className="pan fm" style={{ margin: 0 }} onClick={(e) => e.stopPropagation()} onSubmit={save}>
      <h3 style={{ marginBottom: 8 }}>Edit video</h3>
      <label>Title</label><input value={f.title} maxLength={100} required onChange={(e) => setF({ ...f, title: e.target.value })} />
      <label>Description</label><textarea rows={4} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
      <label>Category</label><select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
      <label className="tg"><input type="checkbox" checked={f.premium} onChange={(e) => setF({ ...f, premium: e.target.checked })} /> Premium video</label>
      {err && <div className="er">{err}</div>}
      <div className="row"><button className="red" disabled={busy}>{busy ? "Saving…" : "Save"}</button><button type="button" onClick={onClose}>Cancel</button></div>
    </form></div>
  );
}

// Save menu: Watch later + the user's playlists + create a playlist
function SaveMenu({ v, setV, close }) {
  const { say } = useApp();
  const [pl, setPl] = useState(null), [name, setName] = useState("");
  useEffect(() => { api(`/playlists/for/${v._id}`).then(setPl).catch((e) => { say(e.message); setPl([]); }); }, []);
  const later = async () => { try { const r = await api(`/videos/${v._id}/watch-later`, { method: "POST" }); setV({ ...v, saved: r.saved }); say(r.saved ? "Saved to Watch later" : "Removed from Watch later"); } catch (e) { say(e.message); } };
  const toggle = async (p) => { try { const r = await api(`/playlists/${p._id}/videos`, { method: "POST", body: { videoId: v._id } }); setPl(pl.map((x) => (x._id === p._id ? { ...x, has: r.has } : x))); say(r.has ? `Saved to ${p.name}` : `Removed from ${p.name}`); } catch (e) { say(e.message); } };
  const create = async (e) => {
    e.preventDefault(); if (!name.trim()) return;
    try { const p = await api("/playlists", { method: "POST", body: { name } }); const r = await api(`/playlists/${p._id}/videos`, { method: "POST", body: { videoId: v._id } }); setPl([{ _id: p._id, name: p.name, has: r.has }, ...pl]); setName(""); say(`Saved to ${p.name}`); } catch (x) { say(x.message); }
  };
  return (
    <div className="menu on savem" onClick={(e) => e.stopPropagation()}>
      <b style={{ padding: "4px 12px" }}>Save video to…</b>
      <label className="tg sv"><input type="checkbox" checked={!!v.saved} onChange={later} /> Watch later</label>
      {!pl && <div className="m">Loading playlists…</div>}
      {pl?.map((p) => <label key={p._id} className="tg sv"><input type="checkbox" checked={p.has} onChange={() => toggle(p)} /> {p.name}</label>)}
      <form onSubmit={create} className="row" style={{ padding: "6px 8px" }}><input className="ci" style={{ flex: 1, minWidth: 0 }} value={name} onChange={(e) => setName(e.target.value)} placeholder="New playlist" maxLength={80} /><button className="red" disabled={!name.trim()}><Icon n="plus" size={14} /></button></form>
      <button onClick={close} style={{ width: "100%" }}>Done</button>
    </div>
  );
}

export default function Watch() {
  const { id } = useParams();
  const nav = useNavigate();
  const { user, say } = useApp();
  const [v, setV] = useState(null), [list, setList] = useState([]), [err, setErr] = useState(""), [theater, setTheater] = useState(false), [acc, setAcc] = useState(null);
  const [capOpen, setCapOpen] = useState(false), [capLang, setCapLang] = useState("en"), [capBusy, setCapBusy] = useState(false);
  const [more, setMore] = useState(false), [saveOpen, setSaveOpen] = useState(false), [editing, setEditing] = useState(false), [busy, setBusy] = useState(""), [dlBlock, setDlBlock] = useState(null), [dlBusy, setDlBusy] = useState(false);
  const load = () => {
    setV(null); setErr(""); setAcc(null); setMore(false); setSaveOpen(false);
    api(`/videos/${id}/access`).then(setAcc).catch(() => setAcc({ allowed: true }));
    api("/videos/" + id).then(setV).catch((e) => setErr(e.message));
    api("/videos?limit=24").then(setList).catch(() => {});
    api(`/videos/${id}/view`, { method: "POST" }).then((r) => r.counted && setV((x) => (x ? { ...x, views: r.views ?? x.views } : x))).catch(() => {});
  };
  useEffect(load, [id, user?.id]);
  useEffect(() => { if (v?.type === "short") nav(`/shorts/${v._id}`, { replace: true }); }, [v?.type, v?._id]);
  useEffect(() => { const c = () => setSaveOpen(false); document.addEventListener("click", c); return () => document.removeEventListener("click", c); }, []);
  const needLogin = () => { if (!user) { nav("/login", { state: { from: "/watch/" + id } }); return true; } };

  const react = async (type) => {
    if (needLogin() || busy) return;
    setBusy("react");
    try { const r = await api(`/videos/${id}/react`, { method: "POST", body: { type: v.myReaction === type ? "none" : type } }); setV((x) => ({ ...x, ...r })); } catch (e) { say(e.message); }
    setBusy("");
  };
  const download = async () => {
    if (needLogin() || dlBusy) return;
    setDlBusy(true);
    try {
      const r = await api("/downloads/request", { method: "POST", body: { videoId: id } });
      const a = document.createElement("a");
      a.href = url(r.path); document.body.appendChild(a); a.click(); a.remove();
      say(r.reused ? "This download is already in progress." : r.duplicate ? "Download started. Repeat download, no extra limit used." : `Download started. ${r.remainingDay} left today.`);
    } catch (e) {
      // Limit, premium and device problems get a clear popup with the next step; other errors are a short message
      if (["quota", "premium", "repeat", "device"].includes(e.code)) setDlBlock({ code: e.code, msg: e.message }); else say(e.message);
    }
    setTimeout(() => setDlBusy(false), 1200);   // stops double clicks and repeated refresh-style requests
  };
  const share = async () => {
    const link = location.href;
    try { if (navigator.share) { await navigator.share({ title: v.title, url: link }); return; } await navigator.clipboard.writeText(link); say("Link copied"); }
    catch (e) { if (e?.name !== "AbortError") prompt("Copy this link", link); }
  };
  const addCap = async (e) => {
    const f = e.target.files[0]; e.target.value = ""; if (!f) return;
    const d = new FormData(); d.append("lang", capLang); d.append("file", f); setCapBusy(true);
    try { const r = await upload(`/videos/${id}/captions`, d, () => {}); setV((x) => ({ ...x, captions: r.captions })); say("Captions added. Press the CC button in the player."); }
    catch (er) { say(er.message); } finally { setCapBusy(false); }
  };
  const delCap = async (lang) => { try { const r = await api(`/videos/${id}/captions/${lang}`, { method: "DELETE" }); setV((x) => ({ ...x, captions: r.captions })); } catch (er) { say(er.message); } };
  const reprocess = async () => {
    try { await api(`/videos/${id}/reprocess`, { method: "POST" }); setV((x) => ({ ...x, status: "processing", processingError: "" })); say("Processing started"); } catch (e) { say(e.message); }
  };
  // while ffmpeg is working, refresh the status so qualities and the thumbnail appear without reloading the page
  useEffect(() => {
    if (v?.status !== "processing") return;
    const t = setInterval(() => api("/videos/" + id).then((n) => setV((x) => (x ? { ...x, ...n } : x))).catch(() => {}), 4000);
    return () => clearInterval(t);
  }, [v?.status, id]);
  const del = async () => {
    if (!confirm(`Delete “${v.title}” permanently? Its comments and the video file will be removed.`)) return;
    try { await api(`/videos/${id}`, { method: "DELETE" }); say("Video deleted"); nav("/your-videos"); } catch (e) { say(e.message); }
  };

  if (err) return <ErrorBox msg={err} retry={() => nav("/")} />;
  if (!v || !acc) return <div className="wp"><div><div className="sk vp" /><div className="sk sk-l" style={{ marginTop: 14 }} /></div></div>;
  const others = list.filter((x) => x._id !== id), next = others[0];
  return (
    <div className={"wp" + (theater ? " theater" : "")}>
      <div>
        {acc.allowed ? <Player key={id} v={v} next={next} onNext={() => nav("/watch/" + next._id)} setTheater={setTheater} /> : <Gate acc={acc} />}
        <h2 className="wt">{v.title}</h2>
        <div className="row wa">
          <Link to={`/channel/${v.owner?._id}`} className="row un0"><Avatar u={v.owner} size={40} /><span><b>{v.owner?.name}</b><div className="m">{compact(v.subscribers || 0)} subscriber{v.subscribers === 1 ? "" : "s"}</div></span></Link>
          <SubscribeButton channelId={v.owner?._id} subscribed={v.subscribed} disabled={!!user && String(user.id) === String(v.owner?._id)} onChange={(r) => setV((x) => ({ ...x, subscribed: r.subscribed, subscribers: r.subscribers }))} />
          <span style={{ flex: 1 }} />
          <span className="pill" role="group" aria-label="Like or dislike">
            <button className={v.myReaction === "like" ? "on" : ""} disabled={!!busy} onClick={() => react("like")} aria-pressed={v.myReaction === "like"}><Icon n="like" size={20} fill={v.myReaction === "like"} /> {compact(v.likes || 0)}</button>
            <button className={v.myReaction === "dislike" ? "on" : ""} disabled={!!busy} onClick={() => react("dislike")} aria-pressed={v.myReaction === "dislike"} aria-label="Dislike"><Icon n="dislike" size={20} fill={v.myReaction === "dislike"} /> {v.dislikes ? compact(v.dislikes) : ""}</button>
          </span>
          <button onClick={share}><Icon n="share" size={18} /> Share</button>
          <button onClick={download} disabled={dlBusy}><Icon n="download" size={18} /> Download</button>
          <span style={{ position: "relative" }}>
            <button onClick={(e) => { e.stopPropagation(); if (!needLogin()) setSaveOpen(!saveOpen); }}><Icon n="save" size={18} /> Save</button>
            {saveOpen && <SaveMenu v={v} setV={setV} close={() => setSaveOpen(false)} />}
          </span>
          {v.canManage && <><button onClick={() => setEditing(true)}><Icon n="edit" size={18} /> Edit</button><button onClick={() => setCapOpen(!capOpen)}><Icon n="cc" size={18} /> Captions</button><button onClick={del}><Icon n="trash" size={18} /> Delete</button></>}
        </div>
        {v.canManage && capOpen && <div className="note cap-pn" role="group" aria-label="Manage captions">
          <b>Captions</b>
          <div className="m">Upload an .srt or .vtt file. Viewers use the CC button.</div>
          {(v.captions || []).map((c) => <div key={c.lang} className="cap-r"><span>{c.label}</span><button onClick={() => delCap(c.lang)}>Remove</button></div>)}
          <div className="cap-r">
            <select value={capLang} onChange={(e) => setCapLang(e.target.value)} aria-label="Caption language">
              {[["en", "English"], ["ta", "Tamil"], ["hi", "Hindi"], ["te", "Telugu"], ["ml", "Malayalam"], ["kn", "Kannada"], ["bn", "Bengali"], ["mr", "Marathi"], ["fr", "French"], ["es", "Spanish"], ["de", "German"], ["ar", "Arabic"], ["ja", "Japanese"], ["zh-CN", "Chinese"]].map(([k, n]) => <option key={k} value={k}>{n}</option>)}
            </select>
            <label className="cap-up">{capBusy ? "Uploading…" : "Choose file"}<input type="file" accept=".srt,.vtt,text/vtt" onChange={addCap} disabled={capBusy} hidden /></label>
          </div>
        </div>}
        {v.canManage && v.status === "processing" && <div className="note" role="status"><span className="spin sm" /> Processing: thumbnails and HD qualities are being created. You can already watch the video.</div>}
        {v.canManage && v.status === "failed" && <div className="note bad2" role="alert"><Icon n="alert" size={18} /> {v.processingError || "This video could not be processed."} <button onClick={reprocess}>Try again</button></div>}
        {v.canManage && v.status === "ready" && (v.qualities || []).length <= 1 && <div className="note"><Icon n="info" size={18} /> Only the uploaded quality exists. <button onClick={reprocess}>Create 144p–1080p qualities</button></div>}
        <div className={"desc" + (more ? " open" : "")} onClick={() => !more && setMore(true)} role="group" aria-label="Video description">
          <div className="dh">{more ? `${(v.views || 0).toLocaleString("en-IN")} views` : views(v.views)}<span> · </span>{more ? new Date(v.createdAt).toLocaleDateString("en-IN", { year: "numeric", month: "short", day: "numeric" }) : ago(v.createdAt)}<span className="tag" style={{ marginLeft: 10 }}>{v.category}</span></div>
          <div className="dt"><Linkify text={v.description || "No description."} /></div>
          {(v.description?.length > 140 || v.description?.includes("\n")) && <button className="mb" onClick={(e) => { e.stopPropagation(); setMore(!more); }}>{more ? "Show less" : "…more"}</button>}
        </div>
        <Comments videoId={id} />
      </div>
      <div>
        <h4 className="m" style={{ margin: "0 0 10px", fontWeight: 500 }}>Up next</h4>
        {!others.length && <p className="m">No other videos yet.</p>}
        {others.map((x) => (
          <Link key={x._id} className="un" to={"/watch/" + x._id}><Thumb v={x} /><div><b>{x.title}</b><div className="m">{x.owner?.name}<br />{views(x.views)} · {ago(x.createdAt)}</div></div></Link>
        ))}
      </div>
      {dlBlock && (
        <div className="mdl" onClick={() => setDlBlock(null)}>
          <div className="pan" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Download not available">
            <div className="sx-ok">
              <span className="big-ic" style={{ background: "#d9302526", color: "#d93025" }}><Icon n={dlBlock.code === "premium" ? "crown" : "download"} size={28} /></span>
              <h2 style={{ margin: 0 }}>{dlBlock.code === "quota" ? "Download limit reached" : dlBlock.code === "premium" ? "Premium video" : dlBlock.code === "device" ? "Device not trusted" : "Already downloaded"}</h2>
              <p className="m">{dlBlock.msg}</p>
              <div className="row" style={{ justifyContent: "center" }}>
                {["quota", "premium"].includes(dlBlock.code) && <Link to="/premium"><button className="red">View plans</button></Link>}
                <Link to="/downloads"><button>My downloads</button></Link>
                <button className="gh" onClick={() => setDlBlock(null)}>Close</button>
              </div>
            </div>
          </div>
        </div>
      )}
      {editing && <EditModal v={v} onClose={() => setEditing(false)} onSaved={(n) => setV((x) => ({ ...x, ...n }))} />}
    </div>
  );
}
