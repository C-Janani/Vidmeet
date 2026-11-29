import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, url } from "../api.js";
import { fmt, ago, grad, views } from "../util.js";
import { Icon } from "../icons.jsx";
import { useApp } from "../context.jsx";

export const CATEGORIES = ["Music", "Movies & TV", "Gaming", "Coding", "Learning", "Tamil Cinema", "Podcasts", "Live", "Other"];

const hue = (s = "") => `hsl(${[...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7)} 55% 40%)`;

// Profile picture (Google photo) or the first letter of the name
export function Avatar({ u, size = 36, className = "" }) {
  const st = { width: size, height: size, fontSize: size * 0.42 };
  return u?.picture
    ? <img className={"av " + className} style={st} src={u.picture} alt="" referrerPolicy="no-referrer" />
    : <span className={"av " + className} style={{ ...st, background: hue(u?.name) }}>{(u?.name || "?")[0].toUpperCase()}</span>;
}

// Thumbnail with duration badge. Falls back to a gradient with a play icon when there is no picture.
export function Thumb({ v, vertical = false }) {
  const [bad, setBad] = useState(false);
  const show = v.thumb && !bad;
  return (
    <div className={"th" + (vertical ? " vt9" : "")} style={show ? undefined : { background: grad(v._id) }}>
      {show ? <img src={url(`/videos/${v._id}/thumb`)} alt="" loading="lazy" onError={() => setBad(true)} className="thi" />
        : <span className="thf"><Icon n="play-fallback" /></span>}
      {v.premium && <span className="cr"><Icon n="crown" size={14} /> Premium</span>}
      {v.available === false && <span className="cr miss"><Icon n="alert" size={14} /> File missing</span>}
      {v.duration > 0 && <span className="d">{fmt(v.duration)}</span>}
    </div>
  );
}

// Card used by Home, search, history, liked videos, subscriptions...
export function VideoCard({ v, children, sub }) {
  const chan = v.owner?._id ? `/channel/${v.owner._id}` : "/";
  return (
    <div className="cdw">
      <Link className="cd" to={`/watch/${v._id}`} aria-label={v.title}><Thumb v={v} /></Link>
      <div className="cdi">
        <Link to={chan} className="cav" aria-label={v.owner?.name}><Avatar u={v.owner} size={36} /></Link>
        <div style={{ minWidth: 0 }}>
          <Link className="cd tt" to={`/watch/${v._id}`}><b>{v.title}</b></Link>
          <Link to={chan} className="m cn">{v.owner?.name}</Link>
          <div className="m">{sub || `${views(v.views)} · ${ago(v.createdAt)}`}</div>
        </div>
      </div>
      {children}
    </div>
  );
}

export function Skeletons({ n = 8 }) {
  return <div className="g">{Array.from({ length: n }, (_, i) => <div key={i} className="sk-card"><div className="sk th" /><div className="sk sk-l" /><div className="sk sk-l s" /></div>)}</div>;
}

export function Empty({ icon = "filevideo", title, children }) {
  return <div className="empty"><Icon n={icon} size={56} /><h3>{title}</h3><p className="m">{children}</p></div>;
}

// Empty state for pages that need an account
export function NeedSignIn({ what }) {
  const nav = useNavigate();
  return <Empty icon="user" title={`Sign in to see ${what}`}><button className="red" onClick={() => nav("/login", { state: { from: location.pathname } })}>Sign in</button></Empty>;
}

// Loads a list from the API with loading / error / reload handling
export function useLoad(path, deps = []) {
  const [s, set] = useState({ data: null, err: "" });
  const load = () => { set({ data: null, err: "" }); return api(path).then((data) => set({ data, err: "" })).catch((e) => set({ data: null, err: e.message })); };
  useEffect(() => { if (path) load(); }, [path, ...deps]);
  return { ...s, reload: load, setData: (d) => set((x) => ({ ...x, data: typeof d === "function" ? d(x.data) : d })) };
}

export const ErrorBox = ({ msg, retry }) => <div className="pan er" role="alert"><Icon n="alert" size={18} /> {msg} {retry && <button onClick={retry}>Try again</button>}</div>;
