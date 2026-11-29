import { Router } from "express";
import mongoose from "mongoose";
import { User, Video, ChannelSub } from "../models.js";
import { auth, h } from "../middleware.js";
import { viewer, httpErr } from "../billing.js";
import { hasMedia } from "../media.js";

const r = Router();
const ok = (id) => { if (!mongoose.isValidObjectId(id)) throw httpErr(404, "Channel not found"); };

// Channels the signed-in user subscribed to
r.get("/subscribed", auth, h(async (req, res) => {
  const rows = await ChannelSub.find({ subscriber: req.uid }).sort("-createdAt").populate("channel", "name username picture");
  res.json(rows.filter((x) => x.channel).map((x) => ({ _id: x.channel._id, name: x.channel.name, username: x.channel.username, picture: x.channel.picture })));
}));

// Public channel page data
r.get("/:id", h(async (req, res) => {
  ok(req.params.id);
  const [u, me] = [await User.findById(req.params.id).select("name username picture createdAt disabled"), await viewer(req)];
  if (!u || u.disabled) throw httpErr(404, "Channel not found");
  const videos = await Video.find({ owner: u._id }).select("file views");
  const live = videos.filter((v) => hasMedia(v));
  res.json({
    _id: u._id, name: u.name, username: u.username, picture: u.picture, joined: u.createdAt,
    videoCount: live.length, totalViews: live.reduce((a, v) => a + (v.views || 0), 0),
    subscribers: await ChannelSub.countDocuments({ channel: u._id }),
    subscribed: me ? !!(await ChannelSub.exists({ subscriber: me._id, channel: u._id })) : false,
    isMe: !!me && String(me._id) === String(u._id),
  });
}));

// Subscribe / unsubscribe (toggle)
r.post("/:id/subscribe", auth, h(async (req, res) => {
  ok(req.params.id);
  if (String(req.params.id) === String(req.uid)) throw httpErr(400, "You cannot subscribe to your own channel");
  if (!(await User.exists({ _id: req.params.id, disabled: { $ne: true } }))) throw httpErr(404, "Channel not found");
  const had = await ChannelSub.findOneAndDelete({ subscriber: req.uid, channel: req.params.id });
  if (!had) await ChannelSub.create({ subscriber: req.uid, channel: req.params.id }).catch(() => {});
  res.json({ subscribed: !had, subscribers: await ChannelSub.countDocuments({ channel: req.params.id }) });
}));

export default r;
