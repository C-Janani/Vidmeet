import { Router } from "express";
import fs from "fs";
import mongoose from "mongoose";
import { User, Video, Comment, CommentReport, LoginLog, Subscription, Session, ChannelSub } from "../models.js";
import { auth, requireAdmin, h } from "../middleware.js";
import { httpErr } from "../billing.js";
import { UPLOAD_DIR } from "../storage.js";
import { hasMedia } from "../media.js";

// Every route here needs a valid session AND the admin role, checked in the database on each request.
const r = Router();
r.use(auth, requireAdmin);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

r.get("/stats", h(async (_q, res) => {
  const day = new Date(Date.now() - 864e5);
  const [users, verified, admins, disabled, videos, comments, openReports, activeSubs, failed24h, signins24h, views] = await Promise.all([
    User.countDocuments(), User.countDocuments({ emailVerified: true }), User.countDocuments({ role: "admin" }), User.countDocuments({ disabled: true }),
    Video.countDocuments(), Comment.countDocuments({ deleted: false, status: { $ne: "removed" } }), Comment.countDocuments({ status: "flagged" }),
    Subscription.countDocuments({ status: { $in: ["active", "cancelled"] }, expiryDate: { $gt: new Date() } }),
    LoginLog.countDocuments({ status: { $in: ["failed", "otp_failed"] }, createdAt: { $gt: day } }),
    LoginLog.countDocuments({ status: { $in: ["success", "otp_verified"] }, createdAt: { $gt: day } }),
    Video.aggregate([{ $group: { _id: null, n: { $sum: "$views" } } }]),
  ]);
  let storageBytes = 0;
  try { for (const f of await fs.promises.readdir(UPLOAD_DIR)) storageBytes += (await fs.promises.stat(`${UPLOAD_DIR}/${f}`).catch(() => ({ size: 0 }))).size; } catch {}
  const missing = (await Video.find().select("file renditions")).filter((v) => !hasMedia(v)).length;
  res.json({ users, verified, admins, disabled, videos, videosMissingFile: missing, comments, openReports, activeSubs, failed24h, signins24h, totalViews: views[0]?.n || 0, storageBytes });
}));

r.get("/users", h(async (req, res) => {
  const q = String(req.query.q || "").trim().slice(0, 60), skip = Math.max(0, +req.query.skip || 0);
  const rx = q && new RegExp(esc(q), "i");
  const list = await User.find(rx ? { $or: [{ name: rx }, { email: rx }, { username: rx }] } : {}).sort("-createdAt").skip(skip).limit(50)
    .select("name email username role emailVerified disabled plan createdAt picture");   // never password or tokens
  const counts = await Video.aggregate([{ $match: { owner: { $in: list.map((u) => u._id) } } }, { $group: { _id: "$owner", n: { $sum: 1 } } }]);
  const by = new Map(counts.map((c) => [String(c._id), c.n]));
  res.json(list.map((u) => ({ id: u._id, name: u.name, email: u.email, username: u.username, role: u.role, emailVerified: u.emailVerified, disabled: u.disabled, plan: u.plan, createdAt: u.createdAt, videos: by.get(String(u._id)) || 0 })));
}));

// Suspend / restore a user. Admins cannot be suspended here, and there is no endpoint that changes roles.
r.post("/users/:id/:action(disable|enable)", h(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw httpErr(404, "User not found");
  const u = await User.findById(req.params.id);
  if (!u) throw httpErr(404, "User not found");
  if (String(u._id) === String(req.uid)) throw httpErr(400, "You cannot suspend your own account");
  if (u.role === "admin") throw httpErr(400, "Administrator accounts cannot be suspended here");
  const off = req.params.action === "disable";
  await User.updateOne({ _id: u._id }, { disabled: off });
  if (off) await Session.updateMany({ user: u._id, revoked: false }, { revoked: true }); // signs them out everywhere immediately
  res.json({ id: u._id, disabled: off });
}));

// All videos, including ones whose file is missing
r.get("/videos", h(async (req, res) => {
  const q = String(req.query.q || "").trim().slice(0, 60), rx = q && new RegExp(esc(q), "i");
  const list = await Video.find(rx ? { title: rx } : {}).sort("-createdAt").limit(100).populate("owner", "name username email");
  res.json(list.map((v) => ({ _id: v._id, title: v.title, owner: v.owner && { _id: v.owner._id, name: v.owner.name, username: v.owner.username }, views: v.views, likes: v.likes.length, premium: v.premium, category: v.category, duration: v.duration, createdAt: v.createdAt, available: hasMedia(v) })));
}));

export default r;
