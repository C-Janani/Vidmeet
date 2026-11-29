import { useEffect, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { api, url } from "../api.js";
import { useApp } from "../context.jsx";
import { bytes } from "../util.js";
import { Icon } from "../icons.jsx";
import { Thumb } from "./Home.jsx";

const dt = (x) => new Date(x).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const STATUS = {
  completed: ["ok", "Completed"], downloading: ["wait", "Downloading"], interrupted: ["bad", "Interrupted"],
  failed: ["bad", "Failed"], blocked: ["bad", "Not allowed"],
};
const FILTERS = [["all", "All"], ["completed", "Completed"], ["downloading", "In progress"], ["problem", "Failed or blocked"]];
const match = (f, d) => f === "all" || (f === "problem" ? ["interrupted", "failed", "blocked"].includes(d.status) : d.status === f);

function Meter({ label, used, total, left }) {
  const full = used >= total;
  return (
    <div>
      <div className="m">{label}</div>
      <div className="n">{left} <small>left of {total}</small></div>
      <div className={"bar" + (full ? " full" : "")} role="progressbar" aria-valuemin="0" aria-valuemax={total} aria-valuenow={used} aria-label={label}><i style={{ width: Math.min(100, (used / total) * 100) + "%" }} /></div>
      <div className="m">{used} used</div>
    </div>
  );
}

export default function Downloads() {
  const { user, ready, say } = useApp();
  const [data, setData] = useState(null), [f, setF] = useState("all");
  const load = () => api("/downloads").then(setData).catch((e) => say(e.message));
  useEffect(() => { if (!user) return; load(); const i = setInterval(load, 5000); return () => clearInterval(i); }, [user]);
  if (!ready) return null;
  if (!user) return <Navigate to="/login" state={{ from: "/downloads" }} replace />;
  if (!data) return <p className="m">Loading…</p>;

  const { quota: q, items } = data;
  const left = Math.max(0, new Date(data.resetsAt) - new Date());
  const shown = items.filter((d) => match(f, d));
  // interrupted, failed or expired: ask for a fresh link (the server decides if quota is used again)
  const again = async (d) => {
    try {
      const r = await api("/downloads/request", { method: "POST", body: { videoId: d.video._id } });
      const a = document.createElement("a"); a.href = url(r.path); document.body.appendChild(a); a.click(); a.remove();
      say(r.duplicate || r.reused ? "Download started. No extra quota used." : `Download started. ${r.remainingDay} left today.`); setTimeout(load, 1500);
    } catch (x) { say(x.message); }
  };
  const toggle = async (e) => { try { await api("/downloads/settings", { method: "PUT", body: { restrict: e.target.checked } }); say(e.target.checked ? "Downloads are now limited to your trusted browsers" : "Download restriction turned off"); load(); } catch (x) { say(x.message); } };

  return (
    <div className="sx">
      <h1>Downloads</h1>
      <p className="lead">Videos you downloaded, and how many downloads your plan has left.</p>

      {data.planExpired && <div className="sx-note warn"><span>Your subscription has ended, so Free plan limits apply now.</span><Link to="/premium"><button className="red">Renew plan</button></Link></div>}

      <div className="sx-sec">
        <div className="row" style={{ justifyContent: "space-between", marginBottom: 8 }}>
          <h2 style={{ margin: 0 }}>{cap(q.plan)} plan download limit</h2>
          {q.plan !== "gold" && <Link to="/premium"><button className="red">Get more downloads</button></Link>}
        </div>
        <div className="sx-quota">
          <Meter label="Today" used={q.usedDay} total={q.perDay} left={q.remainingDay} />
          <Meter label="This month" used={q.usedMonth} total={q.perMonth} left={q.remainingMonth} />
        </div>
        <p className="m" style={{ marginTop: 12 }}>Your daily limit resets at 12:00 AM IST, in {Math.floor(left / 36e5)}h {Math.floor((left % 36e5) / 6e4)}m. Downloading the same video again within 24 hours does not use extra limit (up to 3 times).</p>
      </div>

      <div className="sx-sec">
        <h2>Download history</h2>
        <div className="sx-fil" role="tablist" aria-label="Filter downloads">{FILTERS.map(([k, t]) => <button key={k} role="tab" aria-selected={f === k} className={f === k ? "on" : ""} onClick={() => setF(k)}>{t}</button>)}</div>
        {!shown.length ? (
          <div className="empty" style={{ padding: "28px 8px" }}><Icon n="download" size={36} /><h3>{items.length ? "Nothing in this filter" : "No downloads yet"}</h3><p className="m">{items.length ? "Try another filter." : "Open any video and press Download. It will appear here."}</p></div>
        ) : shown.map((d) => { const s = STATUS[d.status] || ["", d.status]; return (
          <div className="sx-dl" key={d._id}>
            <div>{d.video ? <Link to={"/watch/" + d.video._id}><Thumb v={d.video} /></Link> : <div className="th" style={{ background: "var(--s)" }} />}</div>
            <div style={{ minWidth: 0 }}>
              {d.video ? <Link className="t" to={"/watch/" + d.video._id}>{d.video.title}</Link> : <span className="t">Video removed</span>}
              <div className="m">{dt(d.createdAt)} · {d.size ? bytes(d.size) : "Size unknown"} · {cap(d.plan || "free")} plan</div>
              {d.remainingDay != null && <div className="m">Limit left after this: {d.remainingDay} today, {d.remainingMonth} this month</div>}
              {d.duplicate && <div className="m">Repeat download, no extra limit used</div>}
              {d.reason && <div className="m" style={{ color: d.status === "blocked" || d.status === "failed" ? "#d93025" : undefined }}>{d.reason}</div>}
              {d.status === "downloading" && d.size > 0 && <div className="bar" style={{ marginTop: 6, maxWidth: 260 }}><i style={{ width: Math.min(100, Math.round((d.bytesSent / d.size) * 100)) + "%" }} /></div>}
            </div>
            <div className="x">
              <span className={"sx-chip " + s[0]}>{s[1]}{d.status === "downloading" && d.size ? " " + Math.min(100, Math.round((d.bytesSent / d.size) * 100)) + "%" : ""}</span>
              {d.video && ["interrupted", "failed", "expired"].includes(d.status) && <button onClick={() => again(d)}><Icon n="refresh" size={16} /> Try again</button>}
            </div>
          </div>); })}
      </div>

      <div className="sx-sec">
        <div className="sx-sw">
          <div><b>Only allow downloads on my trusted browsers</b><div className="m">Adds extra safety. Downloads from a new or unverified device will be refused.</div></div>
          <label><input type="checkbox" checked={data.restrict} onChange={toggle} aria-label="Only allow downloads on my trusted browsers" /><span className="m">{data.restrict ? "On" : "Off"}</span></label>
        </div>
      </div>
    </div>
  );
}
