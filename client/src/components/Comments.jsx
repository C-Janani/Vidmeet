import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api.js";
import { useApp } from "../context.jsx";
import { ago } from "../util.js";
import { Icon } from "../icons.jsx";
import { Avatar as Av } from "./Bits.jsx";

const LANGS = [["en", "English"], ["ta", "Tamil"], ["hi", "Hindi"], ["te", "Telugu"], ["ml", "Malayalam"], ["kn", "Kannada"], ["bn", "Bengali"], ["mr", "Marathi"], ["gu", "Gujarati"], ["pa", "Punjabi"], ["ur", "Urdu"], ["fr", "French"], ["es", "Spanish"], ["de", "German"], ["ar", "Arabic"], ["ja", "Japanese"], ["zh-CN", "Chinese"], ["ru", "Russian"]];
const SORTS = [["relevant", "Most relevant"], ["newest", "Newest first"], ["oldest", "Oldest first"], ["liked", "Most liked"]];
const REASONS = [["spam", "Spam"], ["harassment", "Harassment"], ["offensive", "Offensive content"], ["other", "Something else"]];
const MAX = 1000;
const hue = (s = "") => `hsl(${[...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7)} 55% 40%)`;

const Avatar = ({ u, size = 40 }) => <Av u={u} size={size} />;
// "Translate all" asks for many comments at once, so only a few requests run at the same time
const queue = []; let running = 0;
const later = (job) => new Promise((ok, no) => { queue.push({ job, ok, no }); pump(); });
function pump() {
  while (running < 3 && queue.length) {
    const { job, ok, no } = queue.shift(); running++;
    job().then(ok, no).finally(() => { running--; pump(); });
  }
}
const langName = (c = "") => (LANGS.find(([k]) => k === c || k === c.split("-")[0]) || [])[1] || c;

// Last-resort translation straight from the user's browser (used only when the server could not translate)
async function browserTranslate(text, lang) {
  const res = await fetch(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(lang)}&dt=t&q=${encodeURIComponent(text.slice(0, 1000))}`, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error("HTTP " + res.status);
  const d = await res.json();
  const out = Array.isArray(d?.[0]) ? d[0].map((x) => x?.[0] || "").join("") : "";
  if (!out.trim()) throw new Error("empty");
  return { text: out, detected: typeof d[2] === "string" ? d[2] : "" };
}

function Body({ c }) {
  return c.text.split(/(@[a-zA-Z0-9_]{2,20})/g).map((p, i) =>
    p.startsWith("@") && c.mentions.includes(p.slice(1).toLowerCase()) ? <span key={i} className="mn">{p}</span> : p);
}

// Text box with @mention suggestions, CAPTCHA and clear error messages
function Composer({ videoId, parent, onDone, onCancel, placeholder, initial = "" }) {
  const { user } = useApp();
  const [text, setText] = useState(initial), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const [cap, setCap] = useState(null), [ans, setAns] = useState(""), [sugg, setSugg] = useState([]), [focus, setFocus] = useState(!!parent);
  const ref = useRef();
  const grow = () => { const t = ref.current; if (t) { t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 200) + "px"; } };
  useEffect(grow, [text]);
  const open = focus || !!text;
  const loadCap = () => api("/comments/captcha").then(setCap).catch(() => {});

  const change = async (e) => {
    const v = e.target.value.slice(0, MAX); setText(v);
    const m = /(?:^|\s)@([a-zA-Z0-9_]{1,20})$/.exec(v.slice(0, e.target.selectionStart));
    setSugg(m ? await api("/comments/users?q=" + m[1]).catch(() => []) : []);
  };
  const pick = (name) => { setText(text.replace(/@[a-zA-Z0-9_]{1,20}$/, "@" + name + " ")); setSugg([]); ref.current?.focus(); };

  const send = async () => {
    setErr(""); setBusy(true);
    try {
      await api("/comments", { method: "POST", body: { video: videoId, parent, text, ...(cap ? { captchaId: cap.id, captchaAnswer: ans } : {}) } });
      setText(""); setCap(null); setAns(""); setFocus(false); onDone();
    } catch (e) { setErr(e.message); if (e.code === "captcha") { setAns(""); loadCap(); } }
    setBusy(false);
  };

  return (
    <div className="cm cmp">
      <Avatar u={user} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <textarea ref={ref} aria-label={parent ? "Write a reply" : "Add a comment"} className="ct yt" rows={1} value={text} onChange={change} onFocus={() => setFocus(true)} placeholder={placeholder || "Add a comment..."} />
        {sugg.length > 0 && <div className="sg">{sugg.map((s) => <button key={s.username} onClick={() => pick(s.username)}>@{s.username} <span className="m">{s.name}</span></button>)}</div>}
        {open && <>
          {cap && <div className="row" style={{ margin: "6px 0" }}><img src={cap.image} alt="CAPTCHA" height="50" /><button onClick={loadCap} title="New image" aria-label="New CAPTCHA image"><Icon n="refresh" size={16} /></button><input className="ci" value={ans} onChange={(e) => setAns(e.target.value)} placeholder="Type the letters" aria-label="CAPTCHA answer" /></div>}
          {err && <div className="er" role="alert">{err}</div>}
          <div className="row" style={{ justifyContent: "space-between", marginTop: 8 }}>
            <span className="m" style={{ fontSize: 12 }}>{text.length}/{MAX}</span>
            <span className="row"><button className="gh" onClick={() => { setText(""); setFocus(false); setErr(""); onCancel?.(); }}>Cancel</button><button className="red" disabled={busy || !text.trim()} onClick={send}>{busy ? "Posting…" : parent ? "Reply" : "Comment"}</button></span>
          </div>
        </>}
      </div>
    </div>
  );
}

function Item({ c, videoId, lang, reload, all, depth = 0 }) {
  const { user, say } = useApp();
  const [editing, setEditing] = useState(false), [text, setText] = useState(c.text), [replying, setReplying] = useState(false);
  const [showReplies, setShowReplies] = useState(false), [tr, setTr] = useState(null), [report, setReport] = useState(false);
  const [menu, setMenu] = useState(false), [reason, setReason] = useState("spam"), [note, setNote] = useState(""), [busy, setBusy] = useState(false), [trBusy, setTrBusy] = useState(false), [trErr, setTrErr] = useState("");
  useEffect(() => { if (!menu) return; const c = () => setMenu(false); document.addEventListener("click", c); return () => document.removeEventListener("click", c); }, [menu]);
  const need = () => { if (!user) { say("Please sign in first"); return true; } };
  const run = async (fn, ok) => { try { await fn(); if (ok) say(ok); await reload(); } catch (e) { say(e.message); if (e.code === "conflict") reload(); } };

  const getTr = async () => {
    let r;
    try { r = await api(`/comments/${c.id}/translate`, { method: "POST", body: { lang } }); }
    catch (e) {
      // The free hosting server's IP is often blocked by the free translators. This browser's own connection usually is not.
      if (e.code !== "translation") throw e;
      r = await browserTranslate(c.text, lang).catch(() => null);
      if (!r) throw e;
    }
    return r.text.trim() === c.text.trim() ? { text: `This comment is already in ${langName(lang)}.`, same: true } : r;
  };
  useEffect(() => { setTr(null); setTrErr(""); }, [lang]);        // a translation made for another language is no longer valid
  useEffect(() => {                                              // follows the "Translate all" switch
    if (!all || !user || c.deleted || c.removed) { if (!all) setTr(null); return; }
    let live = true;
    setTrBusy(true); setTrErr("");
    later(getTr).then((r) => live && setTr(r)).catch((e) => live && setTrErr(e.message)).finally(() => live && setTrBusy(false));
    return () => { live = false; };
  }, [all, lang, c.id, c.version, user?.id]);

  if (c.deleted || c.removed) return (
    <div className="cm"><span className="av" style={{ background: "var(--s)" }} /><div><i className="m">{c.removed ? "[Removed by moderators]" : "[This comment was deleted]"}</i>
      {c.replies?.length > 0 && <div>{c.replies.map((r) => <Item key={r.id} c={r} videoId={videoId} lang={lang} reload={reload} all={all} depth={1} />)}</div>}</div></div>);

  const react = (type) => !need() && run(() => api(`/comments/${c.id}/react`, { method: "POST", body: { type } }));
  const translate = async () => {
    if (need() || trBusy) return;
    if (tr) return setTr(null);
    setTrBusy(true); setTrErr("");
    try { setTr(await getTr()); }
    catch (e) { setTrErr(e.message); }
    setTrBusy(false);
  };
  const save = () => run(async () => { await api(`/comments/${c.id}`, { method: "PUT", body: { text, version: c.version } }); setEditing(false); }, "Comment updated");
  const del = () => confirm("Delete this comment?") && run(() => api(`/comments/${c.id}`, { method: "DELETE" }), "Comment deleted");
  const sendReport = async () => {
    setBusy(true);
    try { const r = await api(`/comments/${c.id}/report`, { method: "POST", body: { reason, note } }); say(r.message); setReport(false); setNote(""); } catch (e) { say(e.message); }
    setBusy(false);
  };

  return (
    <div className="cm" style={{ alignItems: "flex-start" }}>
      <Avatar u={c.user} size={depth ? 28 : 40} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="row ch" style={{ gap: 6 }}>
          <b className="hn" title={c.user?.name}>@{c.user?.username}</b>
          <span className="m" title={new Date(c.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}>{ago(c.createdAt)}</span>
          {c.edited && <span className="m" title={c.editedAt && new Date(c.editedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}>(edited)</span>}
          {c.location && <span className="m" style={{ display: "inline-flex", alignItems: "center", gap: 2 }}><Icon n="pin" size={12} /> {c.location}</span>}
          {c.script && c.script !== "Latin" && <span className="tag">{c.script}</span>}
          {c.flagged && <span className="bad">Under review</span>}
        </div>
        {editing ? (
          <div style={{ margin: "6px 0" }}>
            <textarea className="ct" rows={3} value={text} onChange={(e) => setText(e.target.value.slice(0, MAX))} />
            <div className="row" style={{ justifyContent: "flex-end", marginTop: 6 }}><button className="gh" onClick={() => { setEditing(false); setText(c.text); }}>Cancel</button><button className="red" disabled={!text.trim()} onClick={save}>Save</button></div>
          </div>
        ) : <div className="cx"><Body c={c} /></div>}
        {tr && <div className="tr3" aria-live="polite">
          <div className="tr3h"><Icon n="translate" size={13} /> {tr.same ? tr.text : `Translated${tr.detected ? " from " + langName(tr.detected) : ""} to ${langName(lang)}`}</div>
          {!tr.same && <div className="tr3b">{tr.text}</div>}
        </div>}
        {trErr && <div className="er" role="alert" style={{ margin: "4px 0" }}>{trErr} <button className="cb2" onClick={translate}>Try again</button></div>}
        <div className="row ca">
          <button className={"cb2 ic2" + (c.myReaction === "like" ? " on" : "")} onClick={() => react("like")} aria-label="Like" aria-pressed={c.myReaction === "like"}><Icon n="like" size={18} fill={c.myReaction === "like"} /><span>{c.likes || ""}</span></button>
          <button className={"cb2 ic2" + (c.myReaction === "dislike" ? " on" : "")} onClick={() => react("dislike")} aria-label="Dislike" aria-pressed={c.myReaction === "dislike"}><Icon n="dislike" size={18} fill={c.myReaction === "dislike"} /><span>{c.dislikes || ""}</span></button>
          {depth === 0 && <button className="cb2 rp" onClick={() => !need() && setReplying(!replying)}>Reply</button>}
          <button className="cb2 rp ctb" disabled={trBusy} onClick={translate} title={`Translate to ${langName(lang)}`}><Icon n="translate" size={16} /> {trBusy ? "Translating…" : tr ? "Show original" : "Translate"}</button>
          <span style={{ position: "relative" }}>
            <button className="cb2 ic2" aria-label="More actions" aria-haspopup="menu" onClick={(e) => { e.stopPropagation(); setMenu(!menu); }}><Icon n="more" size={18} /></button>
            {menu && <div className="menu on cmenu" role="menu" onClick={(e) => e.stopPropagation()}>
              {c.canEdit && <button role="menuitem" onClick={() => { setMenu(false); setEditing(true); }}><Icon n="edit" size={16} /> Edit ({Math.ceil(c.editSecondsLeft / 60)} min left)</button>}
              {c.canEdit && <button role="menuitem" onClick={() => { setMenu(false); del(); }}><Icon n="trash" size={16} /> Delete</button>}
              {user?.role === "admin" && !c.canEdit && <button role="menuitem" onClick={() => { setMenu(false); del(); }}><Icon n="trash" size={16} /> Remove (admin)</button>}
              {!c.mine && <button role="menuitem" onClick={() => { setMenu(false); !need() && setReport(true); }}><Icon n="flag" size={16} /> Report</button>}
            </div>}
          </span>
        </div>
        {report && (
          <div className="pan" style={{ margin: "8px 0", maxWidth: 380 }}>
            <b>Report this comment</b>
            {REASONS.map(([k, t]) => <label key={k} className="tg"><input type="radio" checked={reason === k} onChange={() => setReason(k)} /> {t}</label>)}
            <input className="ci" style={{ width: "100%" }} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add details (optional)" maxLength={300} />
            <div className="row" style={{ marginTop: 8 }}><button className="red" disabled={busy} onClick={sendReport}>Submit report</button><button onClick={() => setReport(false)}>Cancel</button></div>
          </div>)}
        {replying && <Composer videoId={videoId} parent={c.id} placeholder={`Reply to @${c.user?.username}…`} initial={depth ? `@${c.user?.username} ` : ""} onCancel={() => setReplying(false)} onDone={() => { setReplying(false); setShowReplies(true); reload(); }} />}
        {c.replies?.length > 0 && <>
          <button className="vr2" onClick={() => setShowReplies(!showReplies)}><Icon n={showReplies ? "up" : "down"} size={14} /> {showReplies ? "Hide" : "View"} {c.replies.length} {c.replies.length > 1 ? "replies" : "reply"}</button>
          {showReplies && <div className="cmr">{c.replies.map((r) => <Item key={r.id} c={r} videoId={videoId} lang={lang} reload={reload} all={all} depth={1} />)}</div>}</>}
      </div>
    </div>
  );
}

export default function Comments({ videoId }) {
  const { user, say } = useApp();
  const [all, setAll] = useState(false);
  const toggleAll = () => { if (!user) return say("Please sign in to translate comments"); setAll(!all); };
  const [data, setData] = useState(null), [sort, setSort] = useState("relevant"), [err, setErr] = useState("");
  const [lang, setLang] = useState(localStorage.getItem("ytLang") || "en");
  const load = () => api(`/comments?video=${videoId}&sort=${sort}`).then((d) => { setData(d); setErr(""); }).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, [videoId, sort, user]);
  const setL = (l) => { setLang(l); localStorage.setItem("ytLang", l); };

  const [sortOpen, setSortOpen] = useState(false);
  useEffect(() => { if (!sortOpen) return; const c = () => setSortOpen(false); document.addEventListener("click", c); return () => document.removeEventListener("click", c); }, [sortOpen]);
  return (
    <section className="cms" aria-label="Comments">
      <div className="cmh2">
        <div className="row" style={{ gap: 24 }}>
          <h3 className="cmt">{data ? data.count : 0} {data?.count === 1 ? "Comment" : "Comments"}</h3>
          <span style={{ position: "relative" }}>
            <button className="gh sortb" aria-haspopup="menu" aria-expanded={sortOpen} onClick={(e) => { e.stopPropagation(); setSortOpen(!sortOpen); }}><Icon n="sort" size={20} /> {(SORTS.find(([k]) => k === sort) || SORTS[0])[1]}</button>
            {sortOpen && <div className="menu on sortm" role="menu" onClick={(e) => e.stopPropagation()}>{SORTS.map(([k, n]) => <button key={k} role="menuitemradio" aria-checked={sort === k} className={sort === k ? "sel2" : ""} onClick={() => { setSort(k); setSortOpen(false); }}>{n}</button>)}</div>}
          </span>
        </div>
        <div className="trbar">
          <label className="m">Translate to <select aria-label="Translate comments to" value={lang} onChange={(e) => setL(e.target.value)}>{LANGS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
          <button className={"ctb2" + (all ? " on" : "")} aria-pressed={all} onClick={toggleAll}><Icon n="translate" size={16} /> {all ? "Show all originals" : "Translate all"}</button>
        </div>
      </div>
      {user ? <Composer videoId={videoId} onDone={load} /> : <p className="m"><Link to="/login" style={{ color: "var(--link)" }}>Sign in</Link> to comment, like, reply or report.</p>}
      {err && <p className="er">{err}</p>}
      {!data && !err && <p className="m">Loading comments…</p>}
      {data && !data.comments.length && <p className="m">No comments yet. Be the first to comment.</p>}
      {data?.comments.map((c) => <Item key={c.id} c={c} videoId={videoId} lang={lang} reload={load} all={all} />)}
    </section>
  );
}
