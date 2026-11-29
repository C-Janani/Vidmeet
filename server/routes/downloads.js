import { Router } from "express";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { Download, Video, User, Device, Subscription } from "../models.js";
import { auth, h } from "../middleware.js";
import { PLANS } from "../plans.js";
import { syncPlan, dayKey, httpErr } from "../billing.js";
import { lightInfo } from "../security.js";
import { pick } from "../media.js";
import { pathOf } from "../storage.js";

import { UPLOAD_DIR as dir } from "../storage.js";
const TICKET_MIN = 30;       // a download link works for 30 minutes (also allows resuming)
const DUP_HOURS = 24;        // a repeat of the same video inside this window does not use quota again
const MAX_REPEAT = 3;        // ...but only 3 times per video per window (no unlimited downloads)
const STALE_SEC = 120;       // no activity for 2 minutes = interrupted
const MIN_REFUND = 0.1;      // failed to start (under 10% sent) = quota restored
const MAX_REFUNDS = 3;       // restores per day
const month = (d) => d.slice(0, 7);
const r = Router();

// One job at a time per key (this server runs as a single process)
const locks = new Map();
const withLock = async (key, fn) => {
  const prev = locks.get(key) || Promise.resolve();
  let release; const next = new Promise((r) => (release = r));
  const chain = prev.then(() => next);
  locks.set(key, chain);
  await prev;
  try { return await fn(); } finally { release(); if (locks.get(key) === chain) locks.delete(key); }
};

const block = (status, code, message) => Object.assign(httpErr(status, message), { code });

// Cleans up old tickets and interrupted downloads (runs before quota checks)
async function settle(uid) {
  const now = new Date();
  await Download.updateMany({ user: uid, status: "ready", expiresAt: { $lt: now } }, { status: "expired" });
  await Download.updateMany({ user: uid, status: "downloading", lastActive: { $lt: new Date(now.getTime() - STALE_SEC * 1000) } }, { status: "interrupted" });
  const dead = await Download.find({ user: uid, status: "interrupted", expiresAt: { $lt: now }, refundChecked: { $ne: true } });
  for (const d of dead) {
    if (d.counted && d.bytesSent < d.size * MIN_REFUND && (await Download.countDocuments({ user: uid, day: d.day, refunded: true })) < MAX_REFUNDS) {
      d.counted = false; d.refunded = true; d.reason = "Download did not start properly. Quota restored.";
    }
    d.refundChecked = true; await d.save();
  }
}

async function quotaState(u) {
  const P = PLANS[u.plan], day = dayKey();
  const [usedDay, usedMonth] = await Promise.all([
    Download.countDocuments({ user: u._id, day, counted: true }),
    Download.countDocuments({ user: u._id, month: month(day), counted: true }),
  ]);
  return { plan: u.plan, perDay: P.downloadsPerDay, perMonth: P.downloadsPerMonth, usedDay, usedMonth, remainingDay: Math.max(0, P.downloadsPerDay - usedDay), remainingMonth: Math.max(0, P.downloadsPerMonth - usedMonth) };
}

const activeCount = (uid, except) => Download.countDocuments({ user: uid, _id: { $ne: except }, status: "downloading", lastActive: { $gt: new Date(Date.now() - STALE_SEC * 1000) } });

// Subscription, premium and registered-device checks (run when the ticket is created and again before every file request)
async function eligibility(u, v, deviceId) {
  const own = String(v.owner) === String(u._id);
  if (v.premium && !PLANS[u.plan].premium && !own) return "This is a premium video. Upgrade your plan to download it.";
  if (u.restrictDownloads) {
    const dev = await Device.findOne({ user: u._id, deviceId });
    if (!dev || !dev.trustedUntil || dev.trustedUntil < new Date()) return "Downloads are limited to your trusted browsers. Trust this browser at sign-in, or turn the restriction off on the Downloads page.";
  }
  return "";
}

const quotaMessage = (q, u, monthly) => monthly
  ? `You have used all ${q.perMonth} downloads for this month.${u.plan === "free" ? " Upgrade for a higher limit." : ""}`
  : `You have used all ${q.perDay} download${q.perDay > 1 ? "s" : ""} for today. Your quota resets at 12:00 AM IST.${u.plan === "free" ? " Upgrade for more downloads." : ""}`;

// Streams the file. The secret ticket is the credential (a download link cannot send headers).
r.get("/file/:ticket", h(async (req, res) => {
  const gone = () => res.status(410).json({ message: "This download link has expired. Start the download again from the video page." });
  let d = await Download.findOne({ ticket: req.params.ticket });
  if (!d || d.expiresAt < new Date() || !["ready", "downloading", "interrupted"].includes(d.status)) return gone();
  const [u, v] = [await User.findById(d.user), await Video.findById(d.video)];
  if (!u || !v) return gone();
  await syncPlan(u);
  const chosen = pick(v, Math.min(PLANS[d.plan || u.plan].quality, PLANS[u.plan].quality));   // never higher than the plan the user has NOW (expired plan = Free quality)
  const file = chosen?.file ? pathOf(chosen.file) : null;
  const stat = file ? await fs.promises.stat(file).catch(() => null) : null;
  if (!stat) { await Download.updateOne({ _id: d._id }, { status: "failed", reason: "File is not available on the server" }); return res.status(404).json({ message: "The video file is not available." }); }

  // Authorization again: plan may have expired or the device trust removed since the ticket was created
  const why = await eligibility(u, v, d.deviceId);
  if (why) { await Download.updateOne({ _id: d._id }, { status: "blocked", reason: why }); return res.status(403).json({ message: why }); }
  if ((await activeCount(u._id, d._id)) >= PLANS[u.plan].concurrent) return res.status(429).json({ message: `Too many downloads are running at the same time (limit ${PLANS[u.plan].concurrent}). Wait for one to finish.` });

  const now = new Date();
  if (d.status === "ready") {
    // Starting a download is serialized per user, so two devices (or two tabs) starting at the same moment
    // cannot both slip through the quota, the "same video counts once" rule or the simultaneous-downloads limit.
    const fail = await withLock(String(u._id), async () => {
      const day = dayKey(), since = new Date(now.getTime() - DUP_HOURS * 3600e3);
      const repeat = d.duplicate || !!(await Download.exists({ user: u._id, video: v._id, counted: true, _id: { $ne: d._id }, createdAt: { $gt: since } }));
      if ((await activeCount(u._id, d._id)) >= PLANS[u.plan].concurrent) return { status: 429, message: `Too many downloads are running at the same time (limit ${PLANS[u.plan].concurrent}). Wait for one to finish.` };
      d = await Download.findOneAndUpdate({ _id: d._id, status: "ready" }, { status: "downloading", startedAt: now, lastActive: now, counted: !repeat, duplicate: repeat, day, month: month(day) }, { new: true }) || (await Download.findById(d._id));
      if (d.counted) {
        const q = await quotaState(u);
        if (q.usedDay > q.perDay || q.usedMonth > q.perMonth) {
          const m = quotaMessage(q, u, q.usedDay <= q.perDay);
          await Download.updateOne({ _id: d._id }, { status: "blocked", counted: false, reason: m });
          return { status: 429, message: m };
        }
        await Download.updateOne({ _id: d._id }, { remainingDay: q.remainingDay, remainingMonth: q.remainingMonth });
      }
      return null;
    });
    if (fail) return res.status(fail.status).json({ message: fail.message });
  } else if (d.status === "interrupted") {
    await Download.updateOne({ _id: d._id }, { status: "downloading", lastActive: now }); // resume
  }

  const size = stat.size, range = req.headers.range;
  let start = 0, end = size - 1;
  if (range) {
    const [s, e] = range.replace(/bytes=/, "").split("-");
    start = parseInt(s, 10) || 0; end = e ? Math.min(parseInt(e, 10), size - 1) : size - 1;
    if (start >= size) return res.status(416).set("Content-Range", `bytes */${size}`).end();
  }
  const name = (v.title.replace(/[^\w\- ]+/g, "").trim() || "video") + path.extname(chosen.file);
  res.writeHead(range ? 206 : 200, {
    "Content-Type": chosen.mime || "application/octet-stream", "Accept-Ranges": "bytes", "Content-Length": end - start + 1,
    "Content-Disposition": `attachment; filename="${name}"`, ...(range ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}),
  });
  let sent = 0;
  const hb = setInterval(() => Download.updateOne({ _id: d._id }, { lastActive: new Date() }).catch(() => {}), 10000);
  const rs = fs.createReadStream(file, { start, end });
  rs.on("data", (c) => { sent += c.length; });
  res.on("close", async () => {
    clearInterval(hb); rs.destroy();
    try {
      const upd = await Download.findOneAndUpdate({ _id: d._id }, { $inc: { bytesSent: sent }, lastActive: new Date() }, { new: true });
      if (upd.status === "downloading" && upd.bytesSent >= size) await Download.updateOne({ _id: d._id }, { status: "completed", completedAt: new Date() });
    } catch {}
  });
  rs.pipe(res);
}));

r.use(auth);

r.get("/", h(async (req, res) => {
  const u = await syncPlan(await User.findById(req.uid));
  await settle(u._id);
  const items = await Download.find({ user: u._id, status: { $nin: ["ready", "expired"] } }).sort("-createdAt").limit(100).populate("video", "title thumb duration");
  const last = await Subscription.findOne({ user: u._id }).sort("-expiryDate");
  const resetsAt = new Date(new Date(dayKey() + "T00:00:00+05:30").getTime() + 864e5);
  res.json({ quota: await quotaState(u), resetsAt, restrict: !!u.restrictDownloads, planExpired: u.plan === "free" && !!last && last.expiryDate < new Date(), items });
}));

r.put("/settings", h(async (req, res) => {
  await User.updateOne({ _id: req.uid }, { restrictDownloads: !!req.body?.restrict });
  res.json({ restrict: !!req.body?.restrict });
}));

// Step 1: checks everything and creates a short-lived download ticket
r.post("/request", h(async (req, res) => {
  const u = await syncPlan(await User.findById(req.uid));
  await settle(u._id);
  const v = await Video.findById(req.body?.videoId);
  if (!v) throw httpErr(404, "Video not found");
  const info = await lightInfo(req), P = PLANS[u.plan], now = new Date();
  const base = { user: u._id, video: v._id, plan: u.plan, size: 0, ...info };
  // Every blocked attempt is kept for the audit trail, but a refresh storm of the same blocked request is logged once a minute
  const deny = async (status, code, message) => {
    const same = await Download.exists({ user: u._id, video: v._id, status: "blocked", reason: message, createdAt: { $gt: new Date(now.getTime() - 60e3) } });
    if (!same) await Download.create({ ...base, status: "blocked", reason: message, day: dayKey(), month: month(dayKey()), expiresAt: now });
    throw block(status, code, message);
  };

  // Refresh or double click: reuse the open ticket, no extra quota
  const open = await Download.findOne({ user: u._id, video: v._id, status: { $in: ["ready", "downloading", "interrupted"] }, expiresAt: { $gt: now } });
  if (open) { const q = await quotaState(u); return res.json({ path: `/downloads/file/${open.ticket}`, size: open.size, duplicate: open.duplicate, remainingDay: q.remainingDay, reused: true }); }

  if (v.status && v.status !== "ready") return deny(409, "processing", v.status === "failed" ? "This video could not be processed, so it cannot be downloaded." : "This video is still being processed. Try again in a few minutes.");
  const chosen = pick(v, P.quality);
  const stat = chosen ? await fs.promises.stat(pathOf(chosen.file)).catch(() => null) : null;
  if (!stat) return deny(404, "missing", "The video file is not available for download.");
  const why = await eligibility(u, v, info.deviceId);
  if (why) return deny(403, why.startsWith("This is a premium") ? "premium" : "device", why);

  const since = new Date(now.getTime() - DUP_HOURS * 3600e3);
  const dup = await Download.findOne({ user: u._id, video: v._id, counted: true, createdAt: { $gt: since } });
  if (dup && (await Download.countDocuments({ user: u._id, video: v._id, status: { $in: ["downloading", "interrupted", "completed"] }, createdAt: { $gt: since } })) >= MAX_REPEAT)
    return deny(429, "repeat", "You have already downloaded this video several times today. Try again tomorrow.");

  const q = await quotaState(u);
  if (!dup) {
    if (q.remainingDay <= 0) return deny(429, "quota", quotaMessage(q, u, false));
    if (q.remainingMonth <= 0) return deny(429, "quota", quotaMessage(q, u, true));
  }
  if ((await activeCount(u._id)) >= P.concurrent) return deny(429, "busy", `Too many downloads are running at the same time (limit ${P.concurrent}). Wait for one to finish.`);

  const ticket = crypto.randomBytes(24).toString("hex");
  await Download.create({ ...base, ticket, size: stat.size, duplicate: !!dup, status: "ready", day: dayKey(), month: month(dayKey()), expiresAt: new Date(now.getTime() + TICKET_MIN * 60e3) });
  res.json({ path: `/downloads/file/${ticket}`, size: stat.size, duplicate: !!dup, remainingDay: dup ? q.remainingDay : q.remainingDay - 1 });
}));

// Admin audit view: filter by status / plan / user e-mail, or export everything as CSV (?format=csv)
r.get("/audit", h(async (req, res) => {
  if ((await User.findById(req.uid))?.role !== "admin") throw httpErr(403, "Admins only");
  const f = {};
  if (req.query.status) f.status = String(req.query.status);
  if (req.query.plan) f.plan = String(req.query.plan);
  if (req.query.email) { const us = await User.find({ email: new RegExp(String(req.query.email).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") }).select("_id").limit(50); f.user = { $in: us.map((x) => x._id) }; }
  const csv = req.query.format === "csv";
  const rows = await Download.find(f).sort("-createdAt").limit(csv ? 5000 : 200).populate("user", "email name").populate("video", "title");
  if (!csv) return res.json(rows);
  const q = (x) => `"${String(x ?? "").replace(/"/g, '""')}"`;
  const head = ["Time (IST)", "User ID", "Email", "Video ID", "Video", "Plan", "Status", "Counted", "Duplicate", "Size (bytes)", "Remaining today", "Remaining month", "IP", "Browser", "OS", "Device", "Device ID", "Reason"];
  const lines = rows.map((d) => [new Date(d.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }), d.user?._id, d.user?.email, d.video?._id, d.video?.title, d.plan, d.status, d.counted, d.duplicate, d.size, d.remainingDay, d.remainingMonth, d.ip, d.browser, d.os, [d.deviceType, d.deviceModel].filter(Boolean).join(" "), d.deviceId, d.reason].map(q).join(","));
  res.set({ "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="download-audit.csv"' }).send([head.map(q).join(","), ...lines].join("\n"));
}));

export default r;
