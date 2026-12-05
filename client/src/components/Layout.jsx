import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Icon } from "../icons.jsx";
import { useApp } from "../context.jsx";
import { api } from "../api.js";
import { Avatar } from "./Bits.jsx";

const APP_NAME = import.meta.env.VITE_APP_NAME || "YouTube";
const MAIN = [["Home", "/"], ["Shorts", "/shorts"], ["Subscriptions", "/subscriptions"], ["Your channel", "/channel"]];
const MY = [["History", "/history"], ["Playlists", "/playlists"], ["Your videos", "/your-videos"], ["Watch later", "/watch-later"], ["Liked videos", "/liked"]];
const RAIL = [["Home", "/"], ["Shorts", "/shorts"], ["Subscriptions", "/subscriptions"], ["Meeting", "/meeting"], ["Your channel", "/channel"]];

function Header({ toggle }) {
  const { user, setMode, logout, say, mode } = useApp();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const loc = useLocation();
  const [q, setQ] = useState(loc.pathname === "/" ? sp.get("q") || "" : "");
  const [menu, setMenu] = useState(""), [ms, setMs] = useState(false);   // ms: search bar open on phones
  const [listening, setListening] = useState(false), [code, setCode] = useState("");
  const instant = async () => {
    if (!user) return nav("/login", { state: { from: "/meeting" } });
    try { const m = await api("/meetings", { method: "POST", body: { passcode: "" } }); nav("/meeting/" + m.roomId); } catch (e) { say(e.message); }
  };
  const join = async () => {
    const id = (code.trim().split(/[/?#]/).filter(Boolean).pop() || "").toLowerCase();
    if (!user) return nav("/login", { state: { from: "/meeting" } });
    try { await api("/meetings/" + id); setCode(""); nav("/meeting/" + id); } catch (e) { say(e.message); }
  };
  useEffect(() => { const c = () => setMenu(""); document.addEventListener("click", c); return () => document.removeEventListener("click", c); }, []);
  useEffect(() => { if (loc.pathname === "/") setQ(sp.get("q") || ""); }, [loc.pathname, sp]);
  const open = (k) => (e) => { e.stopPropagation(); setMenu(menu === k ? "" : k); };
  const go = (t) => nav(t.trim() ? `/?q=${encodeURIComponent(t.trim())}` : "/");
  const voice = () => {
    const R = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!R) return say("Voice search is not supported in this browser");
    const r = new R();
    r.lang = localStorage.getItem("ytLang") === "ta" ? "ta-IN" : "en-IN";
    r.onresult = (e) => { const t = e.results[0][0].transcript; setQ(t); go(t); };
    r.onerror = (e) => say(e.error === "not-allowed" ? "Microphone permission denied" : "Voice search failed. Try again.");
    r.onend = () => setListening(false);
    setListening(true); r.start(); say("Listening…");
  };
  return (
    <header>
      <div className="hl">
        <button className="ic" onClick={toggle} aria-label="Toggle sidebar"><Icon n="menu" /></button>
        <Link className="logo" to="/" aria-label={APP_NAME + " home"}>
          <svg width="30" height="21" viewBox="0 0 30 21" aria-hidden="true"><rect width="30" height="21" rx="6" fill="#800000" /><path d="M12 6l8 4.5-8 4.5z" fill="#fff" /></svg>
          <span>{APP_NAME}</span><sup className="m" style={{ fontSize: 10, letterSpacing: 0 }}>IN</sup>
        </Link>
      </div>
      <form className={"search" + (ms ? " ms" : "")} role="search" onSubmit={(e) => { e.preventDefault(); setMs(false); go(q); }}>
        <button type="button" className="ic msx" onClick={() => setMs(false)} aria-label="Close search"><Icon n="close" /></button>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search" />
        <button className="sb" type="submit" aria-label="Search"><Icon n="search" /></button>
        <button type="button" className={"ic mic" + (listening ? " live" : "")} onClick={voice} aria-label="Search with your voice" style={{ marginLeft: 8, background: "var(--s)" }}><Icon n="mic" /></button>
      </form>
      <div className="hr">
        <button className="ic msb" onClick={() => { setMs(true); setTimeout(() => document.querySelector(".search.ms input")?.focus(), 50); }} aria-label="Search"><Icon n="search" /></button>
        <button className="cb crt" onClick={open("cr")} aria-haspopup="menu"><Icon n="plus" /><span>Create</span></button>
        <button className="cb crt mtb" onClick={open("mt")} aria-haspopup="menu" aria-label="Meet: start or join a video call"><Icon n="Meeting" /><span>Meet</span></button>
        <button className="ic" aria-label="Toggle light and dark mode" onClick={() => setMode(document.documentElement.dataset.theme === "dark" ? "light" : "dark")}><Icon n="theme" /></button>
        <button className="ic" aria-label="Notifications" onClick={open("nb")}><Icon n="bell" /></button>
        {user ? <button className="ic pfb" onClick={open("pf")} aria-label="Account menu"><Avatar u={user} size={32} /></button> : <button className="cb red" onClick={() => nav("/login")}><Icon n="user" size={18} /> Sign in</button>}
        <div className={"menu" + (menu === "cr" ? " on" : "")}>
          <Link to="/upload?type=video"><Icon n="Your videos" size={18} /> Video</Link><Link to="/upload?type=short"><Icon n="Shorts" size={18} /> Short</Link><Link to="/meeting"><Icon n="Meeting" size={18} /> Meetings</Link>
        </div>
        <div className={"menu mtm" + (menu === "mt" ? " on" : "")}>
          <button onClick={instant}><Icon n="Meeting" size={18} /> Start an instant meeting</button>
          <Link to="/meeting"><Icon n="share" size={18} /> Create a link for later</Link>
          <form className="row" style={{ padding: "6px 10px" }} onSubmit={(e) => { e.preventDefault(); join(); }} onClick={(e) => e.stopPropagation()}>
            <input className="ci" style={{ flex: 1, minWidth: 0 }} value={code} onChange={(e) => setCode(e.target.value)} placeholder="Enter a code or link" aria-label="Meeting code or link" />
            <button className="gh" disabled={!code.trim()}>Join</button></form>
        </div>
        <div className={"menu" + (menu === "nb" ? " on" : "")}><div><b>Notifications</b></div><div className="m">You have no notifications.</div></div>
        {user && (
          <div className={"menu" + (menu === "pf" ? " on" : "")}>
            <div className="row" style={{ padding: "8px 12px" }}><Avatar u={user} size={40} /><div style={{ minWidth: 0 }}><b>{user.name}</b><div className="m">@{user.username} · {user.plan} plan</div></div></div>
            <Link to="/channel"><Icon n="Your channel" size={18} /> Your channel</Link><Link to="/premium"><Icon n="Premium" size={18} /> Plans</Link><Link to="/subscription"><Icon n={user.plan !== "free" ? "crown" : "library"} size={18} /> Subscription{user.plan !== "free" && <span className="pbadge">{user.plan[0].toUpperCase() + user.plan.slice(1)}</span>}</Link><Link to="/downloads"><Icon n="Downloads" size={18} /> Downloads</Link><Link to="/security"><Icon n="lock" size={18} /> Account security</Link>
            {user.role === "admin" && <Link to="/admin"><Icon n="Admin Panel" size={18} /> Admin panel</Link>}
            <div className="m">Appearance</div>
            {["auto", "light", "dark"].map((m) => <button key={m} onClick={() => setMode(m)}>{mode === m ? "✓ " : "   "}{m === "auto" ? "Auto (5 AM–12 PM IST light)" : m[0].toUpperCase() + m.slice(1)}</button>)}
            <button onClick={() => { logout(); nav("/"); }}><Icon n="logout" size={18} /> Sign out</button>
          </div>
        )}
      </div>
    </header>
  );
}

export default function Layout() {
  const { user, toast, say } = useApp();
  const loc = useLocation();
  const [drawer, setDrawer] = useState(false);          // the full menu slides over the page; the narrow icon rail stays
  const [fold, setFold] = useState({ Following: true });   // collapsed groups
  const [space, setSpace] = useState(false);              // "My space" card open
  const [info, setInfo] = useState({ left: null, perDay: null, devices: null, sub: null });
  const [top, setTop] = useState(false);               // floating "back to top" button
  const [openSb, setOpenSb] = useState(false);
  const [subs, setSubs] = useState([]);
  const main = useRef();
  const inShort = /^\/shorts\/[^/]+/.test(loc.pathname);   // full-screen Shorts player: no page scroll, no footer
  useEffect(() => { document.body.classList.add("mini"); }, []);
  useEffect(() => { document.body.classList.toggle("open", openSb); document.body.classList.toggle("drawer", openSb || drawer); }, [openSb, drawer]);
  useEffect(() => { const f = () => say("Server is waking up. This takes up to a minute…"); window.addEventListener("slow-api", f); return () => window.removeEventListener("slow-api", f); }, []);
  useEffect(() => { setOpenSb(false); if (window.innerWidth <= 800) setDrawer(false); window.scrollTo(0, 0); }, [loc.pathname]);
  useEffect(() => { const k = (e) => e.key === "Escape" && (window.innerWidth <= 800 && setDrawer(false), setOpenSb(false)); window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, []);
  useEffect(() => { if (user) api("/channels/subscribed").then(setSubs).catch(() => setSubs([])); else setSubs([]); }, [user?.id, loc.pathname === "/subscriptions"]);
  useEffect(() => {
    if (!user || !(openSb || drawer)) return;
    api("/downloads").then((d) => setInfo((i) => ({ ...i, left: d.quota.remainingDay, perDay: d.quota.perDay }))).catch(() => {});
    api("/subscription/me").then((m) => setInfo((i) => ({ ...i, sub: m }))).catch(() => {});
    api("/security/devices").then((l) => setInfo((i) => ({ ...i, devices: l.filter((d) => d.trusted).length }))).catch(() => {});
  }, [user?.id, user?.plan, openSb, drawer]);
  useEffect(() => {
    const f = () => { setTop(window.scrollY > 500); document.body.classList.toggle("scrolled", window.scrollY > 8); };
    f(); window.addEventListener("scroll", f, { passive: true });
    return () => { window.removeEventListener("scroll", f); document.body.classList.remove("scrolled"); };
  }, []);
  const toggle = () => (window.innerWidth <= 800 ? setOpenSb(!openSb) : setDrawer(!drawer));
  const cap = (t) => (t || "free")[0].toUpperCase() + (t || "free").slice(1);
  const tiles = [
    { k: "meet", t: "Meeting", sub: "Up to 8 people", to: "/meeting", ic: "Meeting" },
    { k: "dl", t: "Downloads", sub: user && info.left != null ? `${info.left} of ${info.perDay} left today` : "Save videos offline", to: "/downloads", ic: "Downloads" },
    user && user.plan !== "free"
      ? { k: "pr", gold: true, t: `${cap(user.plan)} · ${info.sub?.status === "cancelled" ? "Ending" : "Active"}`, sub: info.sub ? `${info.sub.daysLeft} day${info.sub.daysLeft === 1 ? "" : "s"} left` : "Manage your plan", pct: info.sub?.totalDays ? Math.max(4, Math.min(100, (info.sub.daysLeft / info.sub.totalDays) * 100)) : null, to: "/subscription", ic: "Premium" }
      : { k: "pr", t: "Premium", sub: "Upgrade your plan", to: "/premium", ic: "Premium" },
    { k: "sec", t: "Security", sub: user && info.devices != null ? `${info.devices} trusted device${info.devices === 1 ? "" : "s"}` : "Protect your account", to: "/security", ic: "Security" },
  ];
  return (
    <>
      <Header toggle={toggle} />
      {(openSb || drawer) && <div className="scrim" onClick={() => { setOpenSb(false); setDrawer(false); }} />}
      <aside aria-label="Main navigation">
        <div className="rail">
          {RAIL.map(([l, to]) => <NavLink key={l} to={to} end={to === "/"} className={({ isActive }) => (l === "Meeting" ? "meet " : "") + (isActive ? "on" : "")}><Icon n={l} /><span>{l === "Meeting" ? "Meet" : l}</span></NavLink>)}
        </div>
        <div className="sbx">
          {user
            ? <Link to="/channel" className="sbx-pf"><span className="sbx-av">{(user.name || "?")[0].toUpperCase()}</span><span className="sbx-pi"><b>{user.name}</b><em>{cap(user.plan)} plan</em></span></Link>
            : <Link to="/login" className="sbx-pf"><span className="sbx-av"><Icon n="user" size={18} /></span><span className="sbx-pi"><b>Sign in</b><em>Like, comment and subscribe</em></span></Link>}
          <div className="sbx-lb">Quick access</div>
          <div className="sbx-tiles">
            {tiles.map((x) => <Link key={x.k} to={x.to} className={"sbx-tile" + (x.k === "meet" ? " hot" : "") + (x.gold ? " gold" : "")}><span className="sbx-ti"><Icon n={x.ic} size={18} /></span><b>{x.t}</b>{x.pct != null && <span className="sbx-bar"><i style={{ width: x.pct + "%" }} /></span>}<em>{x.sub}</em></Link>)}
          </div>
          <nav className="sbx-nav">
            {MAIN.map(([l, to]) => <NavLink key={l} to={to} end={to === "/"} className={({ isActive }) => "sxl" + (isActive ? " on" : "")}><Icon n={l} size={20} /><span>{l}</span></NavLink>)}
            {user?.role === "admin" && <NavLink to="/admin" className={({ isActive }) => "sxl" + (isActive ? " on" : "")}><Icon n="Admin Panel" size={20} /><span>Admin panel</span></NavLink>}
          </nav>
          <div className="sbx-card">
            <button type="button" className="sbx-ch" aria-expanded={space} onClick={() => setSpace(!space)}><Icon n="My space" size={20} /><span>My space</span><Icon n={space ? "up" : "down"} size={18} /></button>
            {space && MY.map(([l, to]) => <NavLink key={l} to={to} className={({ isActive }) => "sxl sub" + (isActive ? " on" : "")}><Icon n={l} size={18} /><span>{l}</span></NavLink>)}
          </div>
          {subs.length > 0 && <div className="sbx-fol"><div className="sbx-lb">Following</div>{subs.map((c) => <NavLink key={c._id} to={`/channel/${c._id}`} className={({ isActive }) => "sxl ch2" + (isActive ? " on" : "")}><Avatar u={c} size={24} /><span>{c.name}</span></NavLink>)}</div>}
        </div>
      </aside>
      <main ref={main} className={inShort ? "shorts-main" : undefined}><Outlet /></main>
      {top && <button className="fab" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })} aria-label="Back to top"><Icon n="up" size={22} /></button>}
      {!inShort && <footer>
        <div style={{ marginBottom: 10 }}>{["About", "Press", "Copyright", "Contact us", "Creators", "Advertise", "Developers", "Terms", "Privacy", "Policy & Safety", "How it works", "Test new features"].map((t) => <a key={t} href="#!" onClick={(e) => e.preventDefault()}>{t}</a>)}</div>
        <div>© {new Date().getFullYear()} {APP_NAME}. All rights reserved. Educational project, not affiliated with YouTube.</div>
      </footer>}
      <nav className="nav" aria-label="Quick navigation"><NavLink to="/" end><Icon n="Home" size={22} />Home</NavLink><NavLink to="/shorts"><Icon n="Shorts" size={22} />Shorts</NavLink><NavLink to="/upload"><Icon n="plus" size={22} />Upload</NavLink><NavLink to="/meeting"><Icon n="Meeting" size={22} />Meet</NavLink><NavLink to="/channel"><Icon n="Your channel" size={22} />You</NavLink></nav>
      {toast && <div id="toast" role="status" style={{ display: "block" }}>{toast}</div>}
    </>
  );
}
