import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../api.js";
import { useApp } from "../context.jsx";
import { Icon } from "../icons.jsx";
import { ago } from "../util.js";
import { VideoCard, Skeletons, Empty, NeedSignIn, ErrorBox, useLoad } from "../components/Bits.jsx";

export function Playlists() {
  const { user, ready, say } = useApp();
  const { data, err, reload } = useLoad(user ? "/playlists" : null, [user?.id]);
  const [name, setName] = useState(""), [busy, setBusy] = useState(false);
  if (!ready) return null;
  if (!user) return <NeedSignIn what="your playlists" />;
  const create = async (e) => {
    e.preventDefault(); if (!name.trim() || busy) return;
    setBusy(true);
    try { await api("/playlists", { method: "POST", body: { name } }); setName(""); say("Playlist created"); reload(); } catch (x) { say(x.message); }
    setBusy(false);
  };
  return (
    <>
      <h2>Playlists</h2>
      <form className="row" onSubmit={create} style={{ marginBottom: 16 }}>
        <input className="ci" style={{ width: 260 }} value={name} onChange={(e) => setName(e.target.value)} placeholder="New playlist name" maxLength={80} aria-label="Playlist name" />
        <button className="red" disabled={busy || !name.trim()}><Icon n="plus" size={16} /> Create playlist</button>
      </form>
      {err && <ErrorBox msg={err} retry={reload} />}
      {!err && !data && <Skeletons n={3} />}
      {data && !data.length && <Empty icon="Playlists" title="No playlists yet">Create one above, then use Save on any video to add it.</Empty>}
      {data?.length > 0 && <div className="g">{data.map((p) => (
        <Link key={p._id} to={`/playlists/${p._id}`} className="cd plc">
          <div className="th" style={{ background: "var(--s)" }}><span className="thf"><Icon n="Playlists" size={40} /></span><span className="d">{p.count} video{p.count === 1 ? "" : "s"}</span></div>
          <b>{p.name}</b><div className="m">Updated {ago(p.updatedAt)}</div>
        </Link>))}</div>}
    </>
  );
}

export function PlaylistPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const { say } = useApp();
  const { data, err, reload, setData } = useLoad("/playlists/" + id);
  const rename = async () => { const n = prompt("Playlist name", data.name); if (!n || n.trim() === data.name) return; try { await api("/playlists/" + id, { method: "PUT", body: { name: n } }); setData({ ...data, name: n.trim() }); } catch (e) { say(e.message); } };
  const del = async () => { if (!confirm(`Delete the playlist “${data.name}”? The videos themselves are not deleted.`)) return; await api("/playlists/" + id, { method: "DELETE" }); say("Playlist deleted"); nav("/playlists"); };
  if (err) return <ErrorBox msg={err} retry={reload} />;
  if (!data) return <Skeletons n={3} />;
  return (
    <>
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
        <h2 style={{ margin: 0 }}>{data.name} <span className="m">· {data.videos.length} video{data.videos.length === 1 ? "" : "s"}</span></h2>
        <span className="row"><button onClick={rename}><Icon n="edit" size={16} /> Rename</button><button onClick={del}><Icon n="trash" size={16} /> Delete playlist</button></span>
      </div>
      {!data.videos.length && <Empty icon="Playlists" title="This playlist is empty">Open a video and use Save to add it here.</Empty>}
      {data.videos.length > 0 && <div className="g">{data.videos.map((v) => (
        <VideoCard key={v._id} v={v}><button className="cb2 rm" onClick={async () => { await api(`/playlists/${id}/videos/${v._id}`, { method: "DELETE" }); setData({ ...data, videos: data.videos.filter((x) => x._id !== v._id) }); }}><Icon n="close" size={14} /> Remove</button></VideoCard>))}</div>}
    </>
  );
}
