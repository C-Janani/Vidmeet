import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { api } from "../api.js";
import { useApp } from "../context.jsx";
import { Icon } from "../icons.jsx";
import { Empty } from "../components/Bits.jsx";

const dt = (x) => new Date(x).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
const idFrom = (t) => (String(t).trim().split(/[/?#]/).filter(Boolean).pop() || "").toLowerCase();
const FEATURES = [["video", "HD video and clear audio", "Group calls with up to 8 people."], ["lock", "Private by design", "Unguessable room ID, optional passcode, encrypted media."], ["users", "Host controls", "Mute, remove, lock the room, co-hosts, permissions."], ["folder", "Share and record", "Screen sharing, chat with files, local recording."]];

const WORDS = ["everyone", "classes", "teams", "friends"];

export default function Lobby() {
  const { user, ready, say } = useApp();
  const nav = useNavigate();
  const [pass, setPass] = useState(""), [code, setCode] = useState(""), [busy, setBusy] = useState(""), [hist, setHist] = useState(null);
  const [made, setMade] = useState(null), [opts, setOpts] = useState(false);
  const [wi, setWi] = useState(0), [shake, setShake] = useState(false);
  useEffect(() => { const t = setInterval(() => setWi((i) => (i + 1) % WORDS.length), 2600); return () => clearInterval(t); }, []);
  useEffect(() => { if (user) api("/meetings/history").then(setHist).catch(() => setHist([])); }, [user]);
  if (!ready) return null;
  if (!user) return <Navigate to="/login" state={{ from: "/meeting" }} replace />;

  const link = (id) => `${location.origin}/meeting/${id}`;
  const create = async (start) => {
    setBusy(start ? "start" : "create");
    try {
      const m = await api("/meetings", { method: "POST", body: { passcode: pass } });
      if (start) return nav("/meeting/" + m.roomId);
      setMade({ ...m, passcode: pass });
    } catch (e) { say(e.message); }
    setBusy("");
  };
  const invite = (m) => `${link(m.roomId)}${m.passcode ? `\nPasscode: ${m.passcode}` : ""}`;
  const join = async (e) => {
    e.preventDefault();
    const id = idFrom(code);
    setBusy("join");
    try { await api("/meetings/" + id); nav("/meeting/" + id); } catch (x) { say(x.message); setShake(true); setTimeout(() => setShake(false), 500); }
    setBusy("");
  };
  const share = async (m) => { try { if (navigator.share) await navigator.share({ title: "Join my meeting", text: invite(m) }); else { await navigator.clipboard.writeText(invite(m)); say("Invitation copied"); } } catch {} };

  return (
    <div className="lobby">
      <section className="lb-hero">
        <div>
          <h1>Video calls and meetings for <span className="lb-word" key={wi}>{WORDS[wi]}</span></h1>
          <p className="m">Start a meeting or join with a code.</p>
          <div className="row lb-actions">
            <button className="red big" disabled={!!busy} onClick={() => create(true)}><Icon n="Meeting" size={20} /> {busy === "start" ? "Starting…" : "New meeting"}</button>
            <button className="big" disabled={!!busy} onClick={() => create(false)}><Icon n="share" size={20} /> {busy === "create" ? "Creating…" : "Create a link for later"}</button>
          </div>
          <form className={"lb-join" + (code.trim() ? " ready" : "") + (shake ? " shake" : "")} onSubmit={join}>
            <Icon n="Meeting" size={20} />
            <input className="ci" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Enter a code or link" aria-label="Meeting code or link" required />
            <button className="gh" disabled={busy === "join" || !code.trim()}>{busy === "join" ? "Checking…" : "Join"}</button>
          </form>
          <button className="gh lb-set" onClick={() => setOpts(!opts)} aria-expanded={opts}><Icon n="Settings" size={18} /> Meeting settings</button>
          <div className={"lb-optw" + (opts ? " on" : "")} aria-hidden={!opts}><div className="pan lb-opts"><label htmlFor="pc">Passcode (optional)</label>
            <input id="pc" className="ci" style={{ width: "100%" }} value={pass} onChange={(e) => setPass(e.target.value)} placeholder="4 to 12 characters. Guests must enter it to join." maxLength={12} />
            <p className="m" style={{ marginTop: 6 }}>Hosts can lock, mute, remove and manage the call.</p></div></div>
        </div>
        <div className="lb-art" aria-hidden="true">
          <div className="lb-glow" />
          {[[user.name || "You", 0, false, true], ["Asha", 1, true, false], ["Bala", 2, false, false], ["Kavi", 3, true, false]].map(([n, i, mute, talk]) => (
            <div key={i} className={"lb-tile t" + i + (talk ? " talk" : "")}>
              <span className="lb-av">{n[0].toUpperCase()}</span><span className="lb-nm">{n}</span>
              {mute && <span className="lb-mic"><Icon n="micoff" size={12} /></span>}{i === 2 && <span className="lb-hand">✋</span>}
            </div>))}
          <span className="lb-react r1">👍</span><span className="lb-react r2">🎉</span><span className="lb-react r3">❤️</span>
        </div>
      </section>

      {made && (
        <section className="pan lb-made" aria-live="polite">
          <b style={{ fontSize: 18 }}>Your meeting is ready</b>
          <div className="lb-link"><code>{link(made.roomId)}</code></div>
          <div className="m">Room ID <b>{made.roomId}</b>{made.passcode && <> · Passcode <b>{made.passcode}</b></>}</div>
          <div className="row" style={{ marginTop: 10 }}>
            <button onClick={() => { navigator.clipboard?.writeText(invite(made)); say("Invitation copied"); }}><Icon n="save" size={16} /> Copy invitation</button>
            <button onClick={() => share(made)}><Icon n="share" size={16} /> Share</button>
            <button className="red" onClick={() => nav("/meeting/" + made.roomId)}>Start now</button>
          </div>
        </section>)}

      <section className="lb-feat">{FEATURES.map(([ic, t, d], i) => <div key={t} className="pan lb-f" style={{ "--i": i }}><Icon n={ic} size={26} /><b>{t}</b><span className="m">{d}</span></div>)}</section>

      <h3 style={{ margin: "24px 0 8px" }}>Recent meetings</h3>
      {!hist && <p className="m">Loading…</p>}
      {hist && !hist.length && <Empty icon="Meeting" title="No meetings yet">Start your first meeting above.</Empty>}
      {hist?.length > 0 && <div className="pan tw"><table><thead><tr><th>Room</th><th>Host</th><th>Started</th><th>People</th><th /></tr></thead>
        <tbody>{hist.map((m) => <tr key={m.roomId}><td><b>{m.roomId}</b>{m.hasPasscode && <> <Icon n="lock" size={13} /></>}</td><td>{m.host}{m.mine && " (you)"}</td><td>{dt(m.createdAt)}</td><td>{m.people}</td>
          <td>{m.endedAt ? <span className="m">Ended</span> : <Link to={"/meeting/" + m.roomId}><button>Rejoin</button></Link>}</td></tr>)}</tbody></table></div>}
    </div>
  );
}
