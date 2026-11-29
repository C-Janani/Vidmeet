import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { api } from "../api.js";
import { useApp } from "../context.jsx";

const when = (d) => (d ? new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) : "-");
const where = (x) => [x.city, x.region, x.country].filter(Boolean).join(", ") || "Unknown";
const label = { success: "Signed in", failed: "Failed", otp_sent: "OTP sent", otp_verified: "OTP verified", otp_failed: "Wrong OTP" };

export default function Security() {
  const { user, ready, mode, setMode, say } = useApp();
  const [logs, setLogs] = useState([]), [devs, setDevs] = useState([]), [sess, setSess] = useState([]);
  const [days, setDays] = useState(user?.trustDays || 30);
  const load = () => {
    api("/security/logins").then(setLogs).catch(() => {});
    api("/security/devices").then(setDevs).catch(() => {});
    api("/security/sessions").then(setSess).catch(() => {});
  };
  useEffect(() => { if (user) load(); }, [user]);
  if (!ready) return null;
  if (!user) return <Navigate to="/login" state={{ from: "/security" }} replace />;

  const act = async (p, o, msg) => { try { await api(p, o); say(msg); load(); } catch (e) { say(e.message); } };
  return (
    <>
      <h2>Account security</h2>

      <div className="pan"><b>Theme</b>
        <div className="row" style={{ margin: "8px 0" }}>
          {["auto", "light", "dark"].map((m) => <button key={m} className={mode === m ? "red" : ""} onClick={() => setMode(m)}>{m[0].toUpperCase() + m.slice(1)}</button>)}
        </div>
        <span className="m">Set at every sign-in: light 5 AM–12 PM IST, dark otherwise. You can change it any time.</span>
      </div>

      <div className="pan"><b>Trusted browsers</b>
        <div className="row" style={{ margin: "8px 0" }}>
          <span>Skip OTP for</span><input type="number" min="1" max="90" value={days} onChange={(e) => setDays(e.target.value)} style={{ width: 70, padding: 6, border: "1px solid var(--b)", borderRadius: 8, background: "var(--bg)" }} /><span>days after verifying</span>
          <button onClick={() => act("/security/settings", { method: "PUT", body: { trustDays: +days } }, "Saved")}>Save</button>
        </div>
        <div className="tw"><table><thead><tr><th>Browser · OS</th><th>Device</th><th>Last location</th><th>Last used</th><th>Trusted until</th><th /></tr></thead>
          <tbody>{devs.map((d) => <tr key={d._id}><td>{d.browser} · {d.os}{d.current && " (this device)"}</td><td>{d.deviceType} {d.deviceModel}</td><td>{where(d)}</td><td>{when(d.lastUsed)}</td><td>{d.trusted ? when(d.trustedUntil) : "Not trusted"}</td><td><button onClick={() => act(`/security/devices/${d._id}`, { method: "DELETE" }, "Device removed")}>Remove</button></td></tr>)}</tbody></table></div>
      </div>

      <div className="pan"><div className="row" style={{ justifyContent: "space-between" }}><b>Active sessions</b><button onClick={() => act("/security/sessions/revoke-others", { method: "POST" }, "Other sessions signed out")}>Sign out all other sessions</button></div>
        <div className="tw"><table><thead><tr><th>Browser · OS</th><th>IP</th><th>Location</th><th>Signed in</th><th>Last active</th><th /></tr></thead>
          <tbody>{sess.map((s) => <tr key={s._id}><td>{s.browser} · {s.os}</td><td>{s.ip}</td><td>{where(s)}</td><td>{when(s.createdAt)}</td><td>{when(s.lastSeen)}</td><td>{s.current ? <span className="ok">This session</span> : <button onClick={() => act(`/security/sessions/${s._id}`, { method: "DELETE" }, "Session signed out")}>Sign out</button>}</td></tr>)}</tbody></table></div>
      </div>

      <div className="pan"><b>Login history</b>
        <div className="tw"><table><thead><tr><th>Time (IST)</th><th>Status</th><th>Method</th><th>IP</th><th>Browser</th><th>OS</th><th>Device</th><th>Location</th></tr></thead>
          <tbody>{logs.map((l) => <tr key={l._id}><td>{when(l.createdAt)}</td><td><span className={l.status === "failed" || l.status === "otp_failed" ? "bad" : "ok"}>{label[l.status]}</span>{l.reason && <div className="m">{l.reason}</div>}</td><td>{l.method}</td><td>{l.ip}</td><td>{l.browser}</td><td>{l.os}</td><td>{l.deviceType} {l.deviceModel}</td><td>{where(l)}{l.location && <div className="m">{l.location}</div>}</td></tr>)}</tbody></table></div>
      </div>
    </>
  );
}
