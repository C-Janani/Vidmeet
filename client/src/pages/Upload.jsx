import { useEffect, useRef, useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { upload } from "../api.js";
import { useApp } from "../context.jsx";
import { Icon } from "../icons.jsx";
import { bytes, fmt } from "../util.js";
import { CATEGORIES } from "../components/Bits.jsx";

const MAX_MB = 100;
const OK_EXT = /\.(mp4|m4v|webm|ogv|ogg|mov)$/i;

// Grabs a frame of the chosen video in the browser, so every upload gets a real thumbnail (no ffmpeg needed)
function frameOf(file, at) {
  return new Promise((ok) => {
    const el = document.createElement("video"), src = URL.createObjectURL(file);
    const done = (v) => { URL.revokeObjectURL(src); ok(v); };
    el.muted = true; el.preload = "auto"; el.playsInline = true;
    el.onerror = () => done(null);
    el.onloadedmetadata = () => { el.currentTime = Math.min(Math.max(0.5, el.duration * 0.1), el.duration || 1); };
    el.onseeked = () => {
      try {
        const w = 640, h = Math.round((el.videoHeight / el.videoWidth) * w) || 360, c = document.createElement("canvas");
        c.width = w; c.height = h; c.getContext("2d").drawImage(el, 0, 0, w, h);
        c.toBlob((b) => done(b ? { blob: b, url: URL.createObjectURL(b), duration: el.duration, w: el.videoWidth, h: el.videoHeight } : null), "image/jpeg", 0.82);
      } catch { done(null); }
    };
    el.src = src;
    setTimeout(() => done(null), 15000);
  });
}

export default function Upload() {
  const { user, ready } = useApp();
  const nav = useNavigate();
  const [qs, setQs] = useSearchParams();
  const kind = qs.get("type") === "short" ? "short" : "video";      // the upload type chosen by the user
  const setKind = (t) => setQs({ type: t }, { replace: true });
  const [dims, setDims] = useState(null);
  const [f, setF] = useState({ title: "", description: "", category: "Other" });
  const [video, setVideo] = useState(null), [thumb, setThumb] = useState(null), [auto, setAuto] = useState(null);
  const [duration, setDuration] = useState(0), [pct, setPct] = useState(0), [premium, setPremium] = useState(false);
  const [busy, setBusy] = useState(false), [err, setErr] = useState(""), [warn, setWarn] = useState(""), [prep, setPrep] = useState(false);
  const xhr = useRef();
  useEffect(() => () => auto?.url && URL.revokeObjectURL(auto.url), [auto]);
  if (!ready) return null;
  if (!user) return <Navigate to="/login" state={{ from: "/upload" }} replace />;

  const pick = async (e) => {
    const file = e.target.files[0];
    setErr(""); setWarn(""); setAuto(null); setDuration(0); setVideo(null); setDims(null);
    if (!file) return;
    if (!OK_EXT.test(file.name)) return setErr("Unsupported format. Choose an MP4, WebM, OGG, MOV or M4V video.");
    if (file.size > MAX_MB * 1048576) return setErr(`This file is ${bytes(file.size)}. The limit is ${MAX_MB} MB.`);
    setVideo(file);
    if (!f.title) setF((p) => ({ ...p, title: file.name.replace(/\.[^.]+$/, "") }));
    const probe = document.createElement("video");
    if (probe.canPlayType(file.type || "video/mp4") === "") setWarn("This file type may not play. Use MP4 (H.264 + AAC).");
    setPrep(true);
    const r = await frameOf(file, 1);
    setPrep(false);
    if (r) { setAuto(r); setDuration(r.duration); setDims({ w: r.w, h: r.h }); }
    else setWarn("Could not read this video. Try an MP4 (H.264 + AAC).");
  };

  const notVertical = kind === "short" && dims && dims.h <= dims.w;
  const submit = async (e) => {
    e.preventDefault(); setErr("");
    if (!video) return setErr(kind === "short" ? "Choose a vertical video to upload as a Short" : "Choose a video file to upload");
    if (notVertical) return setErr("Please upload a vertical video for a Short.");
    if (prep) return setErr("Please wait, the video is being prepared");
    const d = new FormData();
    d.append("title", f.title); d.append("description", f.description); d.append("category", f.category); d.append("duration", duration || 0);
    d.append("premium", premium); d.append("type", kind);
    if (dims) { d.append("width", dims.w); d.append("height", dims.h); }
    d.append("video", video);
    if (thumb) d.append("thumbnail", thumb); else if (auto?.blob) d.append("thumbnail", auto.blob, "thumb.jpg");
    setBusy(true); setPct(0);
    try { const v = await upload("/videos", d, setPct, (x) => (xhr.current = x)); nav(`/watch/${v._id}`); }
    catch (x) { setErr(x.message); setBusy(false); }
  };

  return (
    <form className="fm" onSubmit={submit}>
      <h2>{kind === "short" ? "Upload Short" : "Upload video"}</h2>
      <div className="utype" role="radiogroup" aria-label="Upload type">
        <button type="button" role="radio" aria-checked={kind === "video"} className={kind === "video" ? "on" : ""} onClick={() => setKind("video")} disabled={busy}><Icon n="Your videos" size={16} /> Video</button>
        <button type="button" role="radio" aria-checked={kind === "short"} className={kind === "short" ? "on" : ""} onClick={() => setKind("short")} disabled={busy}><Icon n="Shorts" size={16} /> Short</button>
      </div>
      <label htmlFor="vf">{kind === "short" ? "Vertical video file" : "Video file"} (MP4, WebM, OGG, MOV · up to {MAX_MB} MB)</label>
      <input id="vf" type="file" accept=".mp4,.m4v,.webm,.ogv,.ogg,.mov,video/mp4,video/webm,video/ogg,video/quicktime" onChange={pick} disabled={busy} />
      {video && <p className="m" style={{ marginBottom: 8 }}>{video.name} · {bytes(video.size)}{duration ? ` · ${fmt(duration)}` : ""}</p>}
      {prep && <p className="m">Preparing preview…</p>}
      {(thumb || auto) && <img className={"tpv" + (kind === "short" ? " tpv9" : "")} alt="Thumbnail preview" src={thumb ? URL.createObjectURL(thumb) : auto.url} />}
      {notVertical && <div className="er" role="alert">This video is horizontal. Please upload a vertical video for a Short.</div>}
      {warn && <div className="rs"><Icon n="alert" size={14} /> {warn}</div>}
      <label htmlFor="vt">Title</label><input id="vt" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={100} required />
      <label htmlFor="vd">Description</label><textarea id="vd" rows={4} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
      <label htmlFor="vc">Category</label><select id="vc" className="sel" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
      <label htmlFor="vth">Custom thumbnail (optional, replaces the automatic one)</label><input id="vth" type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setThumb(e.target.files[0] || null)} />
      <label className="tg"><input type="checkbox" checked={premium} onChange={(e) => setPremium(e.target.checked)} /> Premium video (only Bronze, Silver and Gold plans can watch)</label>
      {busy && <div className="bar" style={{ marginBottom: 12 }} role="progressbar" aria-valuenow={pct}><i style={{ width: pct + "%" }} /></div>}
      {err && <div className="er" role="alert">{err}</div>}
      <div className="row">
        <button className="red" disabled={busy || prep || notVertical} style={{ height: 40, padding: "0 24px" }}>{busy ? `Uploading ${pct}%…` : kind === "short" ? "Upload Short" : "Upload"}</button>
        {busy && <button type="button" onClick={() => { xhr.current?.abort(); setBusy(false); setErr("Upload cancelled"); }}>Cancel</button>}
      </div>
    </form>
  );
}
