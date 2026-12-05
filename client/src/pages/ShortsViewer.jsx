import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Bookmark } from "lucide-react";
import { api, url } from "../api.js";
import { useApp } from "../context.jsx";
import { Icon } from "../icons.jsx";
import { Avatar, ErrorBox } from "../components/Bits.jsx";
import Comments from "../components/Comments.jsx";

const compact = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? (n / 1e3).toFixed(1) + "K" : String(n || 0));

// One short: a 9:16 player with its action buttons. Only the active short (and its neighbours) load a video file.
function Reel({ v, active, near, muted, setMuted, saved, onReact, onComments, onSave, onShare }) {
  const ref = useRef(), seen = useRef(false), last = useRef(0);
  const { user, say } = useApp();
  const [playing, setPlaying] = useState(false), [pct, setPct] = useState(0), [err, setErr] = useState(false), [wait, setWait] = useState(true);
  const [acc, setAcc] = useState(null), [limit, setLimit] = useState(false), [tries, setTries] = useState(0);
  const tk = localStorage.getItem("token");
  const src = url(`/videos/${v._id}/stream`) + "?" + [tk && `t=${tk}`, tries && `r=${tries}`].filter(Boolean).join("&");

  // Premium / missing-file check, and one view count per short
  useEffect(() => {
    if (!active) return;
    api(`/videos/${v._id}/access`).then(setAcc).catch(() => setAcc({ allowed: true }));
    if (!seen.current) { seen.current = true; api(`/videos/${v._id}/view`, { method: "POST" }).catch(() => {}); }
  }, [active, v._id, user?.id]);

  // Play the active short, pause the rest
  useEffect(() => {
    const x = ref.current; if (!x) return;
    if (active && acc?.allowed !== false && !limit) x.play().catch(() => { x.muted = true; setMuted(true); x.play().catch(() => setPlaying(false)); });   // browsers may block sound until the first tap
    else { x.pause(); if (!active) x.currentTime = 0; }
  }, [active, acc, limit, tries]);

  // Report watch time (the Free plan has a daily limit)
  useEffect(() => {
    if (!active || !playing || !user) return;
    const i = setInterval(() => {
      const x = ref.current; if (!x || !x.duration) return;
      api(`/videos/${v._id}/progress`, { method: "PUT", body: { position: x.currentTime, completed: x.currentTime / x.duration >= 0.9, watched: 5 } })
        .then((r) => { if (r.limitReached) { x.pause(); setLimit(true); } }).catch(() => {});
    }, 5000);
    return () => clearInterval(i);
  }, [active, playing, user?.id, v._id]);

  const toggle = () => { const x = ref.current; if (!x) return; x.paused ? x.play().catch(() => {}) : x.pause(); };
  const blocked = acc && acc.allowed === false;
  const why = acc?.reason === "premium" ? ["crown", "This is a premium Short", "Premium videos are available on Bronze, Silver and Gold plans."]
    : acc?.reason === "missing" ? ["alert", "This Short is unavailable", "The video file is missing on the server."]
    : ["lock", "You cannot watch this Short", acc?.message || "Sign in or choose a plan to continue."];

  return (
    <section className="rl-i" aria-label={v.title}>
      <div className="rl-v">
        {!near ? <div className="rl-ph" /> : (
          <video ref={ref} key={tries} src={blocked ? undefined : src} loop playsInline muted={muted} preload={active ? "auto" : "metadata"}
            poster={v.thumb ? url(`/videos/${v._id}/thumb`) : undefined} className="rl-vid" onClick={toggle}
            onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onWaiting={() => setWait(true)} onCanPlay={() => { setWait(false); setErr(false); }} onPlaying={() => setWait(false)}
            onTimeUpdate={(e) => { const x = e.currentTarget; last.current = x.currentTime; if (x.duration) setPct((x.currentTime / x.duration) * 100); }}
            onError={() => { setErr(true); setWait(false); }} />
        )}
        {active && wait && !err && !blocked && <span className="spin rl-spin" aria-label="Loading" />}
        {active && !playing && !wait && !err && !blocked && <button className="rl-play" onClick={toggle} aria-label="Play"><Icon n="play" size={34} /></button>}
        {err && !blocked && <div className="rl-msg"><Icon n="alert" size={26} /><b>Could not play this Short</b><button className="red" onClick={() => { setErr(false); setWait(true); setTries((t) => t + 1); }}>Try again</button></div>}
        {blocked && <div className="rl-msg"><Icon n={why[0]} size={26} /><b>{why[1]}</b><span>{why[2]}</span>{acc.reason !== "missing" && <Link to={user ? "/premium" : "/login"}><button className="red">{user ? "View plans" : "Sign in"}</button></Link>}</div>}
        {limit && <div className="rl-msg"><Icon n="lock" size={26} /><b>Daily watch limit reached</b><span>The Free plan allows 60 minutes a day.</span><Link to="/premium"><button className="red">View plans</button></Link></div>}
        <div className="rl-info">
          <Link to={`/channel/${v.owner?._id}`} className="rl-ch"><Avatar u={v.owner} size={32} /><b>{v.owner?.name}</b></Link>
          <div className="rl-t">{v.title}</div>
        </div>
        <button className="rl-mute" onClick={() => setMuted(!muted)} aria-label={muted ? "Unmute" : "Mute"}><Icon n={muted ? "mute" : "vol"} size={20} /></button>
        <div className="rl-bar" aria-hidden="true"><i style={{ width: pct + "%" }} /></div>
      </div>
      <div className="rl-a">
        <button className={v.myReaction === "like" ? "on" : ""} onClick={() => onReact(v, "like")} aria-pressed={v.myReaction === "like"}><span><Icon n="like" size={24} fill={v.myReaction === "like"} /></span>{compact(v.likes)}</button>
        <button className={v.myReaction === "dislike" ? "on" : ""} onClick={() => onReact(v, "dislike")} aria-pressed={v.myReaction === "dislike"}><span><Icon n="dislike" size={24} fill={v.myReaction === "dislike"} /></span>Dislike</button>
        <button onClick={() => onComments(v)}><span><Icon n="comment" size={24} /></span>Comments</button>
        <button className={saved ? "on" : ""} onClick={() => onSave(v)} aria-pressed={saved} aria-label={saved ? "Remove from saved videos" : "Save to Watch later"}><span><Bookmark className="i" size={24} strokeWidth={1.9} aria-hidden="true" fill={saved ? "currentColor" : "none"} /></span>{saved ? "Saved" : "Save"}</button>
        <button onClick={() => onShare(v)}><span><Icon n="share" size={24} /></span>Share</button>
      </div>
    </section>
  );
}

export default function ShortsViewer() {
  const { id } = useParams();
  const nav = useNavigate();
  const { user, say } = useApp();
  const [list, setList] = useState(null), [err, setErr] = useState("");
  const [cur, setCur] = useState(0), [muted, setMuted] = useState(false), [cm, setCm] = useState(null);
  const [saved, setSaved] = useState(() => new Set());
  const box = useRef(), start = useRef(id), refs = useRef([]), saving = useRef(new Set());
const wheelLock = useRef(false);

  const load = useCallback(async () => {
    setErr(""); setList(null);
    try {
      let l = await api("/videos?kind=shorts&limit=50");
      if (!l.some((x) => x._id === start.current)) {            // opened from a link to a Short that is not in the first page
        try { const one = await api("/videos/" + start.current); if (one.type === "short") l = [one, ...l]; } catch {}
      }
      setList(l);
    } catch (e) { setErr(e.message); }
  }, []);
  useEffect(() => { load(); }, [load, user?.id]);

  // Which Shorts are already in the user's Watch later (the same list the Save button on the watch page uses)
  useEffect(() => {
    if (!user) { setSaved(new Set()); return; }
    let live = true;
    api("/videos/watch-later").then((rows) => { if (live) setSaved(new Set(rows.map((x) => String(x._id)))); }).catch(() => {});
    return () => { live = false; };
  }, [user?.id]);

  // jump to the Short that was opened
  useEffect(() => {
    if (!list) return;
    const i = Math.max(0, list.findIndex((x) => x._id === start.current));
    setCur(i);
    requestAnimationFrame(() => refs.current[i]?.scrollIntoView({ block: "start" }));
  }, [list?.length]);

  // the Short that is mostly on screen is the active one
  useEffect(() => {
    if (!list?.length || !box.current) return;
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting && e.intersectionRatio >= 0.6) setCur(+e.target.dataset.i); }), { root: box.current, threshold: [0.6] });
    refs.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, [list?.length]);

  // keep the address in step so refresh and share links open the same Short
  useEffect(() => { if (list?.[cur] && list[cur]._id !== id) nav(`/shorts/${list[cur]._id}`, { replace: true }); }, [cur, list]);
  useEffect(() => { setCm(null); }, [cur]);

  const go = (d) => { const i = Math.min(Math.max(0, cur + d), (list?.length || 1) - 1); refs.current[i]?.scrollIntoView({ block: "start", behavior: "smooth" }); };
  const handleWheel = (e) => {
  if (Math.abs(e.deltaY) < 20) return;

  e.preventDefault();

  if (wheelLock.current) return;

  wheelLock.current = true;

  go(e.deltaY > 0 ? 1 : -1);

  window.setTimeout(() => {
    wheelLock.current = false;
  }, 700);
};
 useEffect(() => {
    const k = (e) => {
      if (/input|textarea|select/i.test(e.target.tagName) || e.target.isContentEditable) return;
      if (e.key === "ArrowDown" || e.key === "j") { e.preventDefault(); go(1); }
      if (e.key === "ArrowUp" || e.key === "k") { e.preventDefault(); go(-1); }
      if (e.key === "m") setMuted((m) => !m);
    };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  });

  const react = async (v, type) => {
    if (!user) return nav("/login", { state: { from: "/shorts/" + v._id } });
    try { const r = await api(`/videos/${v._id}/react`, { method: "POST", body: { type: v.myReaction === type ? "none" : type } }); setList((l) => l.map((x) => (x._id === v._id ? { ...x, ...r } : x))); } catch (e) { say(e.message); }
  };
  const share = async (v) => {
    const link = location.origin + "/shorts/" + v._id;
    try { if (navigator.share) await navigator.share({ title: v.title, url: link }); else { await navigator.clipboard.writeText(link); say("Link copied"); } } catch {}
  };

  // Save / unsave: the same toggle endpoint the watch page uses (POST /videos/:id/watch-later)
  const save = async (v) => {
    if (!user) return nav("/login", { state: { from: "/shorts/" + v._id } });
    const key = String(v._id);
    if (saving.current.has(key)) return;
    saving.current.add(key);
    try {
      const r = await api(`/videos/${v._id}/watch-later`, { method: "POST" });
      setSaved((s) => { const n = new Set(s); if (r.saved) n.add(key); else n.delete(key); return n; });
      say(r.saved ? "Saved to Watch later" : "Removed from Watch later");
    } catch (e) { say(e.message); }
    finally { saving.current.delete(key); }
  };

  if (err) return <ErrorBox msg={err} retry={load} />;
  if (!list) return <div className="rl-load"><span className="spin" /></div>;
  if (!list.length) return <p className="m">No Shorts yet. Use Create → Short to upload one.</p>;
  return (
    <div className="rl-wrap">
      <div className="rl" ref={box} onWheel={handleWheel}>
        {list.map((v, i) => (
          <div key={v._id} data-i={i} ref={(el) => (refs.current[i] = el)} className="rl-slot">
            <Reel v={v} active={i === cur} near={Math.abs(i - cur) <= 1} muted={muted} setMuted={setMuted} saved={saved.has(String(v._id))} onReact={react} onComments={setCm} onSave={save} onShare={share} />
          </div>
        ))}
      </div>
      <div className="rl-nav">
        <button onClick={() => go(-1)} disabled={cur === 0} aria-label="Previous Short"><Icon n="up" size={22} /></button>
        <button onClick={() => go(1)} disabled={cur >= list.length - 1} aria-label="Next Short"><Icon n="down" size={22} /></button>
      </div>
      {cm && (
        <aside className="rl-cm" aria-label="Comments">
          <div className="rl-cmh"><b>Comments</b><button onClick={() => setCm(null)} aria-label="Close comments"><Icon n="close" size={20} /></button></div>
          <div className="rl-cmb"><Comments key={cm._id} videoId={cm._id} /></div>
        </aside>
      )}
    </div>
  );
}
