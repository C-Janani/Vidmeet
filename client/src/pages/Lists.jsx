import { Link, useNavigate } from "react-router-dom";
import { api } from "../api.js";
import { useApp } from "../context.jsx";
import { Icon } from "../icons.jsx";
import { ago, fmt } from "../util.js";
import { VideoCard, Skeletons, Empty, NeedSignIn, ErrorBox, useLoad, Avatar, Thumb } from "../components/Bits.jsx";

// Generic page for a list of videos that needs sign-in (History, Watch later, Liked videos...)
function VideoList({ title, path, needs, empty, icon, row }) {
  const { user, ready, say } = useApp();
  const { data, err, reload, setData } = useLoad(user ? path : null, [user?.id]);
  if (!ready) return null;
  if (!user) return <NeedSignIn what={needs} />;
  return (
    <>
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}><h2 style={{ margin: 0 }}>{title}</h2>{row?.header?.(data, reload, say)}</div>
      {err && <ErrorBox msg={err} retry={reload} />}
      {!err && !data && <Skeletons n={6} />}
      {data && !data.length && <Empty icon={icon} title={empty[0]}>{empty[1]}</Empty>}
      {data?.length > 0 && <div className="g">{data.map((v) => <VideoCard key={v._id} v={v} sub={row?.sub?.(v)}>{row?.actions?.(v, { reload, setData, say })}</VideoCard>)}</div>}
    </>
  );
}

export const History = () => (
  <VideoList title="Watch history" path="/videos/history" needs="your watch history" icon="History" empty={["No watch history yet", "Videos you watch will appear here."]}
    row={{
      sub: (v) => `Watched ${ago(v.watchedAt)}${v.completed ? " · completed" : v.position ? ` · stopped at ${fmt(v.position)}` : ""}`,
      header: (d, reload, say) => d?.length > 0 && <button onClick={async () => { if (confirm("Clear your entire watch history?")) { await api("/videos/history", { method: "DELETE" }); say("Watch history cleared"); reload(); } }}><Icon n="trash" size={16} /> Clear all history</button>,
      actions: (v, { setData, say }) => <button className="cb2 rm" onClick={async () => { await api(`/videos/history/${v._id}`, { method: "DELETE" }); setData((l) => l.filter((x) => x._id !== v._id)); say("Removed from history"); }}><Icon n="close" size={14} /> Remove</button>,
    }} />
);

export const WatchLater = () => (
  <VideoList title="Watch later" path="/videos/watch-later" needs="your Watch later list" icon="Watch later" empty={["Nothing saved for later", "Use Save on a video page to add it here."]}
    row={{ actions: (v, { setData, say }) => <button className="cb2 rm" onClick={async () => { await api(`/videos/${v._id}/watch-later`, { method: "POST" }); setData((l) => l.filter((x) => x._id !== v._id)); say("Removed from Watch later"); }}><Icon n="close" size={14} /> Remove</button> }} />
);

export const Liked = () => (
  <VideoList title="Liked videos" path="/videos/liked" needs="your liked videos" icon="Liked videos" empty={["No liked videos yet", "Videos you like will be listed here."]} />
);

export function Subscriptions() {
  const { user, ready } = useApp();
  const chans = useLoad(user ? "/channels/subscribed" : null, [user?.id]);
  if (!ready) return null;
  if (!user) return <NeedSignIn what="videos from your subscriptions" />;
  return (
    <>
      <h2>Subscriptions</h2>
      {chans.data?.length > 0 && <div className="chstrip">{chans.data.map((c) => <Link key={c._id} to={`/channel/${c._id}`} className="chs"><Avatar u={c} size={56} /><span>{c.name}</span></Link>)}</div>}
      <VideoFeed />
    </>
  );
}
function VideoFeed() {
  const { data, err, reload } = useLoad("/videos/subscriptions");
  return <>
    {err && <ErrorBox msg={err} retry={reload} />}
    {!err && !data && <Skeletons n={6} />}
    {data && !data.length && <Empty icon="Subscriptions" title="No videos from your subscriptions">Subscribe to a channel on any video page and its newest videos will show up here.</Empty>}
    {data?.length > 0 && <div className="g">{data.map((v) => <VideoCard key={v._id} v={v} />)}</div>}
  </>;
}

// Your videos: manage uploads (edit title, delete). Videos whose file is missing are flagged.
export function YourVideos() {
  const { user, ready, say } = useApp();
  const nav = useNavigate();
  const { data, err, reload, setData } = useLoad(user ? "/videos/mine" : null, [user?.id]);
  if (!ready) return null;
  if (!user) return <NeedSignIn what="your videos" />;
  const del = async (v) => {
    if (!confirm(`Delete “${v.title}” permanently? Its comments and the video file will be removed.`)) return;
    try { await api(`/videos/${v._id}`, { method: "DELETE" }); setData((l) => l.filter((x) => x._id !== v._id)); say("Video deleted"); } catch (e) { say(e.message); }
  };
  const rename = async (v) => {
    const t = prompt("New title", v.title);
    if (!t || t.trim() === v.title) return;
    try { const n = await api(`/videos/${v._id}`, { method: "PUT", body: { title: t } }); setData((l) => l.map((x) => (x._id === v._id ? { ...x, title: n.title } : x))); say("Title updated"); } catch (e) { say(e.message); }
  };
  const retype = async (v) => {
    const type = v.type === "short" ? "video" : "short";
    try { const n = await api(`/videos/${v._id}`, { method: "PUT", body: { type } }); setData((l) => l.map((x) => (x._id === v._id ? { ...x, type: n.type } : x))); say(type === "short" ? "Moved to Shorts" : "Moved to Videos"); } catch (e) { say(e.message); }
  };
  return (
    <>
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}><h2 style={{ margin: 0 }}>Your videos</h2><span className="row"><button onClick={() => nav("/upload?type=short")}><Icon n="Shorts" size={16} /> Upload Short</button><button className="red" onClick={() => nav("/upload?type=video")}><Icon n="upload" size={16} /> Upload video</button></span></div>
      {err && <ErrorBox msg={err} retry={reload} />}
      {!err && !data && <Skeletons n={4} />}
      {data && !data.length && <Empty icon="Your videos" title="You have not uploaded any videos">Use Upload video to publish your first one.</Empty>}
      {data?.length > 0 && <div className="g">{data.map((v) => (
        <VideoCard key={v._id} v={v}>
          {v.available === false && <div className="er" style={{ margin: "4px 0" }}>File missing. Delete this video and upload it again.</div>}
          <div className="row"><button className="cb2" onClick={() => rename(v)}><Icon n="edit" size={14} /> Edit title</button><button className="cb2" onClick={() => retype(v)}><Icon n="Shorts" size={14} /> {v.type === "short" ? "Move to Videos" : "Move to Shorts"}</button><button className="cb2" onClick={() => del(v)}><Icon n="trash" size={14} /> Delete</button></div>
        </VideoCard>))}</div>}
    </>
  );
}

// Shorts: only content uploaded as a Short
export function Shorts() {
  const { data, err, reload } = useLoad("/videos?kind=shorts");
  return (
    <>
      <h2>Shorts</h2>
      {err && <ErrorBox msg={err} retry={reload} />}
      {!err && !data && <Skeletons n={6} />}
      {data && !data.length && <Empty icon="Shorts" title="No Shorts yet">Use Create → Short to upload a vertical video and it will appear here.</Empty>}
      {data?.length > 0 && <div className="gs">{data.map((v) => (
        <Link key={v._id} to={`/shorts/${v._id}`} className="cd sh9"><Thumb v={v} vertical /><b>{v.title}</b><div className="m">{v.owner?.name}</div></Link>
      ))}</div>}
    </>
  );
}

// Explore pages: Music, Movies & TV and Live are category views
export function Category({ title, category, icon, extra }) {
  const { data, err, reload } = useLoad(`/videos?category=${encodeURIComponent(category)}`);
  return (
    <>
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}><h2 style={{ margin: 0 }}>{title}</h2>{extra}</div>
      {err && <ErrorBox msg={err} retry={reload} />}
      {!err && !data && <Skeletons n={6} />}
      {data && !data.length && <Empty icon={icon} title={`No ${title} videos yet`}>Choose “{category}” as the category when you upload a video and it will appear here.</Empty>}
      {data?.length > 0 && <div className="g">{data.map((v) => <VideoCard key={v._id} v={v} />)}</div>}
    </>
  );
}

// Premium videos (the plan benefit shortcut on the Subscription page)
export function PremiumVideos() {
  const { data, err, reload } = useLoad("/videos?premium=1");
  return (
    <>
      <h2>Premium videos</h2>
      {err && <ErrorBox msg={err} retry={reload} />}
      {!err && !data && <Skeletons n={6} />}
      {data && !data.length && <Empty icon="crown" title="No premium videos yet">Videos marked as premium by their uploaders appear here.</Empty>}
      {data?.length > 0 && <div className="g">{data.map((v) => <VideoCard key={v._id} v={v} />)}</div>}
    </>
  );
}
