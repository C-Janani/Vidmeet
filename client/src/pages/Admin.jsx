import { useEffect, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { api } from "../api.js";
import { useApp } from "../context.jsx";
import { Icon } from "../icons.jsx";
import { bytes } from "../util.js";

const dt = (x) => new Date(x).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
const REASON = { spam: "Spam", harassment: "Harassment", offensive: "Offensive content", other: "Other" };
const ACTION = { reported: "Reported", auto_blocked: "Auto-blocked", report_dismissed: "Report dismissed", comment_removed: "Comment removed", comment_restored: "Comment restored", comment_deleted_by_author: "Deleted by author" };

export default function Admin() {
  const { user, ready, say } = useApp();
  const [tab, setTab] = useState("dashboard"), [filter, setFilter] = useState("open");
  const [items, setItems] = useState(null), [log, setLog] = useState([]), [hist, setHist] = useState(null);
  const load = () => {
    api("/comments/admin/reports?status=" + filter).then(setItems).catch((e) => say(e.message));
    api("/comments/admin/log").then(setLog).catch(() => {});
  };
  useEffect(() => { if (user?.role === "admin") load(); }, [user, filter]);
  if (!ready) return null;
  if (!user) return <Navigate to="/login" state={{ from: "/admin" }} replace />;
  if (user.role !== "admin") return <div className="pan"><h2>Admin Panel</h2><p className="m">Only administrators can open this page.</p></div>;

  const resolve = async (id, action) => {
    const note = action === "restore" ? "" : prompt("Add a note for the moderation log (optional)") ?? null;
    if (note === null) return;
    try { await api(`/comments/admin/${id}/resolve`, { method: "POST", body: { action, note } }); say("Done"); load(); } catch (e) { say(e.message); }
  };
  const history = async (id) => { try { setHist(await api("/comments/admin/history/" + id)); } catch (e) { say(e.message); } };

  return (
    <>
      <h2>Admin Panel</h2>
      <div className="row" style={{ marginBottom: 12 }}>
        {[["dashboard", "Dashboard"], ["users", "Users"], ["videos", "Videos"], ["downloads", "Download audit"], ["reports", "Reported comments"], ["log", "Moderation log"]].map(([k, t]) => <button key={k} className={tab === k ? "red" : ""} onClick={() => setTab(k)}>{t}</button>)}
      </div>

      {tab === "dashboard" && <Dash />}
      {tab === "users" && <Users />}
      {tab === "videos" && <Videos />}
      {tab === "downloads" && <DownloadAudit />}

      {tab === "reports" && <>
        <div className="row" style={{ marginBottom: 12 }}>
          <button className={filter === "open" ? "red" : ""} onClick={() => setFilter("open")}>Waiting for review</button>
          <button className={filter === "all" ? "red" : ""} onClick={() => setFilter("all")}>All reported</button>
        </div>
        {!items && <p className="m">Loading…</p>}
        {items && !items.length && <div className="pan m">Nothing to review right now.</div>}
        {items?.map(({ comment: c, reports }) => (
          <div className="pan" key={c.id}>
            <div className="row" style={{ justifyContent: "space-between" }}>
              <span><b>{c.user?.name}</b> <span className="m">@{c.user?.username} · {dt(c.createdAt)}{c.edited ? " · edited" : ""} · on </span>{c.video && <Link to={"/watch/" + c.video._id} style={{ color: "#065fd4" }}>{c.video.title}</Link>}</span>
              <span className={c.status === "flagged" ? "bad" : c.status === "removed" ? "bad" : "ok"}>{c.status === "flagged" ? "Under review" : c.status === "removed" ? "Removed" : "Visible"}</span>
            </div>
            <p style={{ margin: "8px 0", whiteSpace: "pre-wrap" }}>{c.deleted ? <i className="m">(deleted by the author) </i> : null}{c.text}</p>
            <p className="m">{c.reportCount} report{c.reportCount > 1 ? "s" : ""}</p>
            {reports.map((r, i) => <div key={i} className="rs"><b>{REASON[r.reason]}</b> by @{r.reporter?.username} · {dt(r.createdAt)}{r.note && <> · “{r.note}”</>}{r.status !== "open" && <span className="m"> · {r.status}{r.resolution ? ": " + r.resolution : ""}</span>}</div>)}
            <div className="row" style={{ marginTop: 8 }}>
              {c.status === "flagged" && <><button onClick={() => resolve(c.id, "dismiss")}>Keep comment (dismiss)</button><button className="red" onClick={() => resolve(c.id, "remove")}>Remove comment</button></>}
              {c.status === "removed" && <button onClick={() => resolve(c.id, "restore")}>Restore comment</button>}
              {c.status === "visible" && <button className="red" onClick={() => resolve(c.id, "remove")}>Remove comment</button>}
              {c.edited && <button onClick={() => history(c.id)}>Edit history</button>}
            </div>
          </div>))}
      </>}

      {tab === "log" && <div className="pan tw"><table>
        <thead><tr><th>Time</th><th>Action</th><th>By</th><th>User concerned</th><th>Details</th></tr></thead>
        <tbody>{log.map((l) => <tr key={l._id}><td>{dt(l.createdAt)}</td><td>{ACTION[l.action] || l.action}</td><td>{l.actor ? "@" + l.actor.username : "system"}</td><td>{l.targetUser ? "@" + l.targetUser.username : "-"}</td><td>{l.reason}{l.text && <div className="m">“{l.text}”</div>}</td></tr>)}
          {!log.length && <tr><td colSpan="5" className="m">No moderation activity yet.</td></tr>}</tbody></table></div>}

      {hist && <div className="mdl" onClick={() => setHist(null)}><div className="pan" onClick={(e) => e.stopPropagation()}>
        <b>Edit history</b><p style={{ margin: "8px 0" }}><b>Current:</b> {hist.current}</p>
        {hist.history.map((h, i) => <div key={i} className="rs"><span className="m">{dt(h.at)} (replaced):</span> {h.text}</div>)}
        <button onClick={() => setHist(null)}>Close</button></div></div>}
    </>
  );
}

function Dash() {
  const { say } = useApp();
  const [d, setD] = useState(null);
  useEffect(() => { api("/admin/stats").then(setD).catch((e) => say(e.message)); }, []);
  if (!d) return <p className="m">Loading…</p>;
  const cards = [["users", "Users", d.users, `${d.verified} verified · ${d.disabled} suspended · ${d.admins} admin`], ["Your videos", "Videos", d.videos, d.videosMissingFile ? `${d.videosMissingFile} with a missing file` : "all files present"],
    ["eye", "Total views", d.totalViews.toLocaleString("en-IN"), ""], ["Meeting", "Comments", d.comments, `${d.openReports} waiting for review`], ["Premium", "Active subscriptions", d.activeSubs, ""],
    ["lock", "Failed sign-ins (24 h)", d.failed24h, `${d.signins24h} successful`], ["folder", "Storage used", bytes(d.storageBytes), "uploaded videos"]];
  return <div className="mt">{cards.map(([ic, t, n, sub]) => <div className="pan stat" key={t}><Icon n={ic} size={22} /><div className="m">{t}</div><b style={{ fontSize: 26 }}>{n}</b><div className="m">{sub}</div></div>)}</div>;
}

function Users() {
  const { user, say } = useApp();
  const [q, setQ] = useState(""), [list, setList] = useState(null);
  const load = (t = q) => api("/admin/users?q=" + encodeURIComponent(t)).then(setList).catch((e) => say(e.message));
  useEffect(() => { load(""); }, []);
  const toggle = async (u) => {
    if (!confirm(u.disabled ? `Restore ${u.email}?` : `Suspend ${u.email}? They will be signed out everywhere and cannot sign in.`)) return;
    try { await api(`/admin/users/${u.id}/${u.disabled ? "enable" : "disable"}`, { method: "POST" }); say(u.disabled ? "User restored" : "User suspended"); load(); } catch (e) { say(e.message); }
  };
  return <>
    <form className="row" onSubmit={(e) => { e.preventDefault(); load(); }} style={{ marginBottom: 12 }}><input className="ci" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email or @username" style={{ width: 280 }} aria-label="Search users" /><button>Search</button></form>
    {!list ? <p className="m">Loading…</p> : <div className="pan tw"><table>
      <thead><tr><th>User</th><th>Email</th><th>Role</th><th>Plan</th><th>Videos</th><th>Joined</th><th>Status</th><th></th></tr></thead>
      <tbody>{list.map((u) => <tr key={u.id}><td><b>{u.name}</b><div className="m">@{u.username}</div></td><td>{u.email}</td><td>{u.role}</td><td>{u.plan}</td><td>{u.videos}</td><td>{dt(u.createdAt)}</td>
        <td>{u.disabled ? <span className="bad">Suspended</span> : u.emailVerified ? <span className="ok">Active</span> : <span className="m">Unverified</span>}</td>
        <td>{u.role !== "admin" && String(u.id) !== String(user.id) && <button onClick={() => toggle(u)}>{u.disabled ? "Restore" : "Suspend"}</button>}</td></tr>)}
        {!list.length && <tr><td colSpan="8" className="m">No users found.</td></tr>}</tbody></table></div>}
  </>;
}

function Videos() {
  const { say } = useApp();
  const [q, setQ] = useState(""), [list, setList] = useState(null);
  const load = (t = q) => api("/admin/videos?q=" + encodeURIComponent(t)).then(setList).catch((e) => say(e.message));
  useEffect(() => { load(""); }, []);
  const del = async (v) => { if (!confirm(`Delete “${v.title}” by ${v.owner?.name}? The file and its comments are removed permanently.`)) return; try { await api("/videos/" + v._id, { method: "DELETE" }); say("Video deleted"); load(); } catch (e) { say(e.message); } };
  return <>
    <form className="row" onSubmit={(e) => { e.preventDefault(); load(); }} style={{ marginBottom: 12 }}><input className="ci" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by title" style={{ width: 280 }} aria-label="Search videos" /><button>Search</button></form>
    {!list ? <p className="m">Loading…</p> : <div className="pan tw"><table>
      <thead><tr><th>Title</th><th>Channel</th><th>Category</th><th>Views</th><th>Likes</th><th>Uploaded</th><th>File</th><th></th></tr></thead>
      <tbody>{list.map((v) => <tr key={v._id}><td><Link to={"/watch/" + v._id} style={{ color: "#065fd4" }}>{v.title}</Link>{v.premium && <span className="tag" style={{ marginLeft: 6 }}>Premium</span>}</td><td>{v.owner?.name}</td><td>{v.category}</td><td>{v.views}</td><td>{v.likes}</td><td>{dt(v.createdAt)}</td>
        <td>{v.available ? <span className="ok">OK</span> : <span className="bad">Missing</span>}</td><td><button onClick={() => del(v)}><Icon n="trash" size={14} /> Delete</button></td></tr>)}
        {!list.length && <tr><td colSpan="8" className="m">No videos found.</td></tr>}</tbody></table></div>}
  </>;
}

// Every download attempt (completed, interrupted, failed, blocked) with who, what, where and when
function DownloadAudit() {
  const { say } = useApp();
  const [rows, setRows] = useState(null), [f, setF] = useState({ status: "", plan: "", email: "" });
  const qs = (x = f, extra = "") => "?" + new URLSearchParams({ ...x, ...(extra ? { format: extra } : {}) }).toString();
  const load = (x = f) => api("/downloads/audit" + qs(x)).then(setRows).catch((e) => say(e.message));
  useEffect(() => { load(); }, []);
  const csv = async () => {
    try {
      const r = await fetch((import.meta.env.VITE_API_URL || "/api") + "/downloads/audit" + qs(f, "csv"), { headers: { Authorization: "Bearer " + localStorage.getItem("token") } });
      if (!r.ok) throw new Error("Could not export the audit");
      const a = document.createElement("a"); a.href = URL.createObjectURL(await r.blob()); a.download = "download-audit.csv"; a.click(); URL.revokeObjectURL(a.href);
    } catch (e) { say(e.message); }
  };
  const set = (k) => (e) => { const x = { ...f, [k]: e.target.value }; setF(x); if (k !== "email") load(x); };
  return <>
    <form className="row" onSubmit={(e) => { e.preventDefault(); load(); }} style={{ marginBottom: 12 }}>
      <input className="ci" value={f.email} onChange={set("email")} placeholder="User e-mail" style={{ width: 220 }} aria-label="Filter by user e-mail" />
      <select className="ci" value={f.status} onChange={set("status")} aria-label="Filter by status"><option value="">All statuses</option>{["completed", "downloading", "interrupted", "failed", "blocked", "ready", "expired"].map((x) => <option key={x}>{x}</option>)}</select>
      <select className="ci" value={f.plan} onChange={set("plan")} aria-label="Filter by plan"><option value="">All plans</option>{["free", "bronze", "silver", "gold"].map((x) => <option key={x}>{x}</option>)}</select>
      <button className="red">Search</button><button type="button" onClick={csv}>Export CSV</button>
    </form>
    {!rows ? <p className="m">Loading…</p> : <div className="pan tw"><table>
      <thead><tr><th>Time</th><th>User</th><th>Video</th><th>Plan</th><th>Status</th><th>Size</th><th>Left</th><th>IP</th><th>Device</th></tr></thead>
      <tbody>{rows.map((d) => <tr key={d._id}><td>{dt(d.createdAt)}</td><td>{d.user?.email || "-"}<div className="m">{d.user?._id}</div></td><td>{d.video?.title || "Removed"}<div className="m">{d.video?._id}</div></td><td>{d.plan}</td>
        <td><span className={d.status === "completed" ? "ok" : ["failed", "blocked", "interrupted"].includes(d.status) ? "bad" : "m"}>{d.status}</span>{d.duplicate && <div className="m">repeat</div>}{d.reason && <div className="m">{d.reason}</div>}</td>
        <td>{d.size ? bytes(d.size) : "-"}</td><td>{d.remainingDay != null ? `${d.remainingDay} / ${d.remainingMonth}` : "-"}</td><td>{d.ip || "-"}</td><td>{d.browser}<div className="m">{d.os} · {d.deviceType}{d.deviceModel ? " " + d.deviceModel : ""}</div></td></tr>)}
        {!rows.length && <tr><td colSpan="9" className="m">No download records found.</td></tr>}</tbody></table></div>}
  </>;
}
