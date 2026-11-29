import { Router } from "express";
import { Device, Session, LoginLog, User } from "../models.js";
import { auth, h } from "../middleware.js";

const r = Router();
r.use(auth);

r.get("/logins", h(async (req, res) => res.json(await LoginLog.find({ user: req.uid }).sort("-createdAt").limit(100))));

r.get("/devices", h(async (req, res) => {
  const cur = String(req.headers["x-device-id"] || "");
  const list = await Device.find({ user: req.uid }).sort("-lastUsed");
  res.json(list.map((d) => ({ ...d.toObject(), current: d.deviceId === cur, trusted: !!d.trustedUntil && d.trustedUntil > new Date() })));
}));
r.delete("/devices/:id", h(async (req, res) => { await Device.deleteOne({ _id: req.params.id, user: req.uid }); res.json({ ok: true }); }));

r.get("/sessions", h(async (req, res) => {
  const list = await Session.find({ user: req.uid, revoked: false }).sort("-lastSeen").limit(30);
  res.json(list.map((s) => ({ ...s.toObject(), current: String(s._id) === String(req.sid) })));
}));
r.delete("/sessions/:id", h(async (req, res) => { await Session.updateOne({ _id: req.params.id, user: req.uid }, { revoked: true }); res.json({ ok: true }); }));
r.post("/sessions/revoke-others", h(async (req, res) => {
  await Session.updateMany({ user: req.uid, _id: { $ne: req.sid } }, { revoked: true });
  res.json({ ok: true });
}));

// Configurable trusted-device period (1 to 90 days)
r.put("/settings", h(async (req, res) => {
  const d = Math.round(+req.body?.trustDays);
  if (!(d >= 1 && d <= 90)) return res.status(400).json({ message: "Choose between 1 and 90 days" });
  await User.updateOne({ _id: req.uid }, { trustDays: d });
  res.json({ trustDays: d });
}));

export default r;
