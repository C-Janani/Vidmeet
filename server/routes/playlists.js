import { Router } from "express";
import mongoose from "mongoose";
import { Playlist, Video, User } from "../models.js";
import { auth, h } from "../middleware.js";
import { httpErr } from "../billing.js";
import { hasMedia } from "../media.js";
import { exists } from "../storage.js";

const r = Router();
r.use(auth);
const mine = async (req) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw httpErr(404, "Playlist not found");
  const p = await Playlist.findOne({ _id: req.params.id, user: req.uid });
  if (!p) throw httpErr(404, "Playlist not found");
  return p;
};
const OWNER = "name username picture";

r.get("/", h(async (req, res) => {
  const list = await Playlist.find({ user: req.uid }).sort("-updatedAt");
  res.json(list.map((p) => ({ _id: p._id, name: p.name, count: p.videos.length, updatedAt: p.updatedAt, cover: p.videos[0]?.video || null })));
}));

// Which of my playlists contain this video (for the Save menu on the watch page)
r.get("/for/:videoId", h(async (req, res) => {
  const list = await Playlist.find({ user: req.uid }).sort("-updatedAt");
  res.json(list.map((p) => ({ _id: p._id, name: p.name, has: p.videos.some((x) => String(x.video) === req.params.videoId) })));
}));

r.post("/", h(async (req, res) => {
  const name = String(req.body?.name || "").trim().slice(0, 80);
  if (!name) throw httpErr(400, "Give the playlist a name");
  if ((await Playlist.countDocuments({ user: req.uid })) >= 50) throw httpErr(400, "You can have up to 50 playlists");
  const p = await Playlist.create({ user: req.uid, name });
  res.status(201).json({ _id: p._id, name: p.name, count: 0 });
}));

r.get("/:id", h(async (req, res) => {
  const p = await (await mine(req)).populate({ path: "videos.video", populate: { path: "owner", select: OWNER } });
  const me = await User.findById(req.uid);
  res.json({
    _id: p._id, name: p.name,
    videos: p.videos.filter((x) => x.video && hasMedia(x.video)).map((x) => {
      const v = x.video;
      return { _id: v._id, title: v.title, duration: v.duration, views: v.views, premium: v.premium, createdAt: v.createdAt, thumb: !!v.thumb && exists(v.thumb), available: true, owner: v.owner, likes: v.likes.length, dislikes: v.dislikes.length, myReaction: v.likes.some((y) => String(y) === String(me._id)) ? "like" : null };
    }),
  });
}));

r.put("/:id", h(async (req, res) => {
  const p = await mine(req);
  const name = String(req.body?.name || "").trim().slice(0, 80);
  if (!name) throw httpErr(400, "Give the playlist a name");
  p.name = name; await p.save();
  res.json({ _id: p._id, name: p.name });
}));

r.delete("/:id", h(async (req, res) => { const p = await mine(req); await p.deleteOne(); res.json({ ok: true }); }));

// Add / remove a video (toggle when "video" is sent to POST)
r.post("/:id/videos", h(async (req, res) => {
  const p = await mine(req), vid = req.body?.videoId;
  if (!mongoose.isValidObjectId(vid) || !(await Video.exists({ _id: vid }))) throw httpErr(404, "Video not found");
  const has = p.videos.some((x) => String(x.video) === String(vid));
  if (has) p.videos = p.videos.filter((x) => String(x.video) !== String(vid));
  else { if (p.videos.length >= 500) throw httpErr(400, "A playlist can hold up to 500 videos"); p.videos.unshift({ video: vid }); }
  await p.save();
  res.json({ has: !has, count: p.videos.length });
}));

r.delete("/:id/videos/:videoId", h(async (req, res) => {
  const p = await mine(req);
  p.videos = p.videos.filter((x) => String(x.video) !== req.params.videoId);
  await p.save();
  res.json({ ok: true, count: p.videos.length });
}));

export default r;
