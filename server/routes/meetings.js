import { Router } from "express";
import crypto from "crypto";
import { Meeting, User } from "../models.js";
import { auth, h } from "../middleware.js";
import { httpErr } from "../billing.js";
import { rooms, hashPass } from "../meeting.js";

const r = Router();
r.use(auth);
const word = (n) => [...Array(n)].map(() => "abcdefghijklmnopqrstuvwxyz"[crypto.randomInt(26)]).join("");
const ID_RE = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/;
const MAX = () => +process.env.MEETING_MAX || 8;

// Free public STUN by default. Add a TURN server in ICE_SERVERS (JSON) so calls work across different networks.
r.get("/ice", h(async (_q, res) => {
  let iceServers = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }];
  try { if (process.env.ICE_SERVERS) iceServers = JSON.parse(process.env.ICE_SERVERS); } catch { console.error("ICE_SERVERS is not valid JSON"); }
  res.json({ iceServers, max: MAX() });
}));

r.get("/history", h(async (req, res) => {
  const list = await Meeting.find({ $or: [{ host: req.uid }, { "participants.user": req.uid }] }).sort("-createdAt").limit(20).populate("host", "name");
  res.json(list.map((m) => ({ roomId: m.roomId, host: m.host?.name, createdAt: m.createdAt, endedAt: m.endedAt, people: m.participants.length, mine: String(m.host?._id) === req.uid, hasPasscode: !!m.passcodeHash })));
}));

r.post("/", h(async (req, res) => {
  const pass = String(req.body?.passcode || "").trim();
  if (pass && (pass.length < 4 || pass.length > 12)) throw httpErr(400, "Passcode must be 4 to 12 characters");
  let roomId;
  for (let i = 0; i < 5; i++) { roomId = `${word(3)}-${word(4)}-${word(3)}`; if (!(await Meeting.exists({ roomId }))) break; }
  await Meeting.create({ roomId, host: req.uid, passcodeHash: pass ? hashPass(pass) : "" });
  res.status(201).json({ roomId, hasPasscode: !!pass });
}));

r.get("/:id", h(async (req, res) => {
  const id = String(req.params.id).toLowerCase();
  const m = ID_RE.test(id) && (await Meeting.findOne({ roomId: id }));
  if (!m || m.endedAt) throw httpErr(404, "This meeting was not found or has already ended.");
  const live = rooms.get(id);
  res.json({ roomId: id, needsPasscode: !!m.passcodeHash && String(m.host) !== req.uid, locked: !!live?.locked, people: live?.people.size || 0, max: MAX(), isHost: String(m.host) === req.uid });
}));

export const meetingStore = {
  get: async (roomId) => { const m = await Meeting.findOne({ roomId }); return m && { hostId: m.host, passcodeHash: m.passcodeHash, ended: !!m.endedAt }; },
  end: (roomId) => Meeting.updateOne({ roomId }, { endedAt: new Date() }),
  log: (roomId, user, name) => Meeting.updateOne({ roomId, "participants.user": { $ne: user } }, { $push: { participants: { user, name, joinedAt: new Date() } } }).catch(() => {}),
};
export default r;
