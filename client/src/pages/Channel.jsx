import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../api.js";
import { useApp } from "../context.jsx";
import { Icon } from "../icons.jsx";
import { views } from "../util.js";
import { Avatar, VideoCard, Skeletons, Empty, NeedSignIn, ErrorBox, useLoad } from "../components/Bits.jsx";

const count = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? (n / 1e3).toFixed(1) + "K" : n);
export const SubscribeButton = ({ channelId, subscribed, onChange, disabled }) => {
  const { user, say } = useApp();
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  const click = async () => {
    if (!user) return nav("/login", { state: { from: location.pathname } });
    setBusy(true);
    try { const r = await api(`/channels/${channelId}/subscribe`, { method: "POST" }); onChange(r); say(r.subscribed ? "Subscribed" : "Unsubscribed"); } catch (e) { say(e.message); }
    setBusy(false);
  };
  if (disabled) return null;
  return <button className={subscribed ? "subd" : "subs"} disabled={busy} onClick={click}>{subscribed && <Icon n="bell" size={18} />}{subscribed ? "Subscribed" : "Subscribe"}</button>;
};

// /channel (own channel) and /channel/:id (any channel)
export default function Channel() {
  const { id } = useParams();
  const { user, ready } = useApp();
  const target = id || user?.id;
  const [ch, setCh] = useState(null), [err, setErr] = useState("");
  const vids = useLoad(target ? `/videos?owner=${target}` : null);
  useEffect(() => { setCh(null); setErr(""); if (target) api("/channels/" + target).then(setCh).catch((e) => setErr(e.message)); }, [target]);
  if (!ready) return null;
  if (!id && !user) return <NeedSignIn what="your channel" />;
  if (err) return <ErrorBox msg={err} />;
  if (!ch) return <Skeletons n={3} />;
  return (
    <>
      <div className="chhead">
        <Avatar u={ch} size={96} />
        <div style={{ minWidth: 0, flex: 1 }}>
          <h2 style={{ margin: "0 0 4px", fontSize: 28 }}>{ch.name}</h2>
          <div className="m">@{ch.username} · {count(ch.subscribers)} subscriber{ch.subscribers === 1 ? "" : "s"} · {ch.videoCount} video{ch.videoCount === 1 ? "" : "s"} · {views(ch.totalViews)}</div>
          <div className="m">Joined {new Date(ch.joined).toLocaleDateString("en-IN", { year: "numeric", month: "long", day: "numeric" })}</div>
          <div className="row" style={{ marginTop: 10 }}>
            {ch.isMe ? <><Link to="/upload"><button className="red"><Icon n="upload" size={16} /> Upload video</button></Link><Link to="/your-videos"><button>Manage videos</button></Link></>
              : <SubscribeButton channelId={ch._id} subscribed={ch.subscribed} onChange={(r) => setCh({ ...ch, subscribed: r.subscribed, subscribers: r.subscribers })} />}
          </div>
        </div>
      </div>
      <h3 style={{ margin: "20px 0 12px" }}>Videos</h3>
      {vids.err && <ErrorBox msg={vids.err} retry={vids.reload} />}
      {!vids.err && !vids.data && <Skeletons n={4} />}
      {vids.data && !vids.data.length && <Empty icon="Your videos" title="This channel has no videos yet">{ch.isMe ? "Upload your first video to get started." : "Check back later."}</Empty>}
      {vids.data?.length > 0 && <div className="g">{vids.data.map((v) => <VideoCard key={v._id} v={v} />)}</div>}
    </>
  );
}
