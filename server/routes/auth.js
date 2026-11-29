import { Router } from "express";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import { OAuth2Client } from "google-auth-library";
import { User, Otp, Session } from "../models.js";
import { auth, h } from "../middleware.js";
import { syncPlan } from "../billing.js";
import { ensureUsername } from "../users.js";
import { limit } from "../ratelimit.js";
import { clientInfo, logLogin, otpReasons, markVerified, startSession, sendOtp, checkOtp, OTP_MINUTES } from "../security.js";

const r = Router();
const google = new OAuth2Client();
// Same value as VITE_GOOGLE_CLIENT_ID in client/.env (stray spaces or quotes are ignored)
const googleId = () => String(process.env.GOOGLE_CLIENT_ID || "").trim().replace(/^["']|["']$/g, "");
if (googleId()) console.log(`Google sign-in is on (client ID ${googleId().slice(0, 14)}…). It must be the same as VITE_GOOGLE_CLIENT_ID in client/.env`); else console.warn("Google sign-in is OFF: set GOOGLE_CLIENT_ID in server/.env");
const MAX_TRIES = 5, RESEND_SECONDS = 30;
// Only these fields ever leave the server. password, otp data, ips and tokens are never included.
const pub = (u) => ({ id: u._id, name: u.name, email: u.email, role: u.role, theme: u.theme, plan: u.plan, trustDays: u.trustDays, username: u.username, picture: u.picture });
const otpToken = (u, o) => jwt.sign({ id: u._id, oid: o._id, purpose: "otp" }, process.env.JWT_SECRET, { expiresIn: `${OTP_MINUTES}m` });
const str = (v, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const isAdminEmail = (e) => !!process.env.ADMIN_EMAIL && e.toLowerCase() === process.env.ADMIN_EMAIL.trim().toLowerCase();

const byIpEmail = (req) => `${req.ip}|${str(req.body?.email).toLowerCase()}`;
const loginLimit = limit({ name: "login", windowMs: 15 * 60e3, max: 10, by: byIpEmail });
const registerLimit = limit({ name: "register", windowMs: 60 * 60e3, max: 10 });
const otpLimit = limit({ name: "otp", windowMs: 15 * 60e3, max: 30 });
const resendLimit = limit({ name: "resend", windowMs: 15 * 60e3, max: 8 });

// The admin role is granted only to the ADMIN_EMAIL account AFTER its email address is verified.
async function ensureRole(user) {
  if (user.emailVerified && user.role !== "admin" && isAdminEmail(user.email)) { user.role = "admin"; await User.updateOne({ _id: user._id }, { role: "admin" }); }
  return user;
}

// Creates the session for a verified sign-in
// Theme rule at every sign-in (IST): 5:00 AM to 11:59 AM = light, any other time = dark.
// It is saved in the profile, so the user can change it later and the choice follows them on every device until the next sign-in.
const istHour = () => +new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: "Asia/Kolkata" }).format(new Date());
export const loginTheme = () => (istHour() >= 5 && istHour() < 12 ? "light" : "dark");

async function grant(res, user, info, status = 200) {
  await ensureRole(user);
  user.theme = loginTheme();
  await User.updateOne({ _id: user._id }, { theme: user.theme });
  res.status(status).json({ token: await startSession(user, info), user: pub(user) });
}

async function askOtp(res, user, info, method, reasons) {
  const { otp, masked } = await sendOtp(user, info, method, reasons);
  await logLogin(user, user.email, info, method, "otp_sent", reasons.join("; "));
  res.json({ otpRequired: true, otpToken: otpToken(user, otp), email: masked, reasons, trustDays: user.trustDays, purpose: method === "register" ? "register" : "login" });
}

// Decides: sign in now, or ask for an OTP first
async function finishLogin(req, res, user, method) {
  if (user.disabled) return res.status(403).json({ message: "This account has been suspended. Contact support." });
  const info = await clientInfo(req);
  const reasons = await otpReasons(user, info);
  if (!user.emailVerified) reasons.unshift("Verify your email address");
  if (user.role === "admin" || isAdminEmail(user.email)) reasons.push("Administrator accounts verify by email on every sign-in");
  if (process.env.OTP_EVERY_LOGIN === "true") reasons.push("Verification is required on every sign-in");
  if (!reasons.length) { await logLogin(user, user.email, info, method, "success"); return grant(res, user, info); }
  await askOtp(res, user, info, method, [...new Set(reasons)]);
}

r.post("/register", registerLimit, h(async (req, res) => {
  const name = str(req.body?.name, 60), email = str(req.body?.email, 120).toLowerCase(), password = typeof req.body?.password === "string" ? req.body.password : "";
  if (!name || !email || !password) return res.status(400).json({ message: "Name, email and password are required" });
  if (!/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ message: "Enter a valid email address" });
  if (password.length < 8) return res.status(400).json({ message: "Password must be at least 8 characters" });
  if (password.length > 72) return res.status(400).json({ message: "Password must be at most 72 characters" });
  const hashed = await bcrypt.hash(password, 12);
  let user = await User.findOne({ email });
  if (user?.emailVerified) return res.status(409).json({ message: "This email is already registered. Sign in instead." });
  if (user) { user.name = name; user.password = hashed; await user.save(); }   // earlier sign-up was never verified: let the real owner take it over
  else {
    user = await User.create({ name, email, role: "user", emailVerified: false, trustDays: +process.env.TRUST_DAYS || 30, password: hashed });
    await ensureUsername(user);
  }
  // No session yet. The account works only after the code e-mailed to this address is entered.
  await askOtp(res, user, await clientInfo(req), "register", ["Verify your email address"]);
}));

r.post("/login", loginLimit, h(async (req, res) => {
  const email = str(req.body?.email, 120).toLowerCase(), password = typeof req.body?.password === "string" ? req.body.password : "";
  const user = email && (await User.findOne({ email }));
  if (!user || !(await bcrypt.compare(password, user.password))) {
    await logLogin(user, email, await clientInfo(req), "password", "failed", "Wrong email or password");
    return res.status(401).json({ message: "Invalid email or password" });
  }
  await finishLogin(req, res, user, "password");
}));

// Sign in with Google: verify the ID token on the server, then apply the same rules
r.post("/google", otpLimit, h(async (req, res) => {
  if (!googleId()) return res.status(503).json({ message: "Google sign-in is not configured on the server" });
  let p;
  try { p = (await google.verifyIdToken({ idToken: str(req.body?.credential, 4000), audience: googleId() })).getPayload(); }
  catch (e) {
    console.error("[google] ID token rejected:", e.message);   // the real reason is printed in the server terminal
    const m = String(e.message);
    const hint = process.env.NODE_ENV === "production" ? "" :
      /audience|recipient/i.test(m) ? " The Client ID in server/.env does not match the one in client/.env." :
      /too (early|late)|expired/i.test(m) ? " Your computer's date and time look wrong. Turn on automatic time." :
      /ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONN|fetch|network/i.test(m) ? " The server could not reach Google. Check the internet connection." : "";
    return res.status(401).json({ message: "Google sign-in failed." + (hint || " Please try again.") });
  }
  if (!p.email_verified) return res.status(401).json({ message: "Your Google email is not verified" });
  let user = await User.findOne({ $or: [{ googleId: p.sub }, { email: p.email.toLowerCase() }] });
  if (!user) {
    user = await User.create({ name: p.name || p.email.split("@")[0], email: p.email, googleId: p.sub, picture: p.picture, emailVerified: true, trustDays: +process.env.TRUST_DAYS || 30, password: await bcrypt.hash(crypto.randomUUID(), 10) });
    await ensureUsername(user);
    const info = await clientInfo(req);
    await markVerified(user, info, true);
    await logLogin(user, user.email, info, "google", "success", "Account created");
    return grant(res, user, info, 201);
  }
  if (user.disabled) return res.status(403).json({ message: "This account has been suspended. Contact support." });
  const patch = {};
  if (!user.googleId) patch.googleId = p.sub;
  if (p.picture && user.picture !== p.picture) patch.picture = p.picture;
  if (!user.emailVerified) patch.emailVerified = true; // Google already verified this address
  if (Object.keys(patch).length) { Object.assign(user, patch); await user.save(); }
  await finishLogin(req, res, user, "google");
}));

r.post("/verify-otp", otpLimit, h(async (req, res) => {
  const t = req.body?.otpToken, code = str(req.body?.code, 12), trustDevice = req.body?.trustDevice === true;
  let d;
  try { d = jwt.verify(t, process.env.JWT_SECRET); if (d.purpose !== "otp") throw 0; }
  catch { return res.status(401).json({ message: "Verification expired. Please sign in again." }); }
  const [user, info] = [await User.findById(d.id), await clientInfo(req)];
  if (!user) return res.status(400).json({ message: "Please sign in again." });
  // Count the attempt atomically BEFORE comparing, so parallel guesses cannot exceed the limit
  const otp = await Otp.findOneAndUpdate({ _id: d.oid, expiresAt: { $gt: new Date() }, attempts: { $lt: MAX_TRIES } }, { $inc: { attempts: 1 } }, { new: true });
  if (!otp) {
    const old = await Otp.findById(d.oid);
    return old && old.expiresAt > new Date() ? res.status(429).json({ message: "Too many wrong attempts. Request a new code." }) : res.status(400).json({ message: "This code has expired. Request a new one." });
  }
  if (otp.deviceId !== info.deviceId) return res.status(400).json({ message: "Verify from the same browser you signed in with." });
  if (!checkOtp(otp, code)) {
    await logLogin(user, user.email, info, otp.method, "otp_failed", `Wrong code (${otp.attempts}/${MAX_TRIES})`);
    const left = MAX_TRIES - otp.attempts;
    return res.status(400).json({ message: left <= 0 ? "Too many wrong attempts. Request a new code." : `Incorrect code. ${left} attempt${left > 1 ? "s" : ""} left.` });
  }
  if (user.disabled) return res.status(403).json({ message: "This account has been suspended. Contact support." });
  await Otp.deleteOne({ _id: otp._id });
  if (!user.emailVerified) { user.emailVerified = true; await User.updateOne({ _id: user._id }, { emailVerified: true }); }
  await markVerified(user, info, trustDevice);
  await logLogin(user, user.email, info, otp.method, "otp_verified", trustDevice ? "Device trusted" : "");
  await grant(res, user, info, otp.method === "register" ? 201 : 200);
}));

r.post("/resend-otp", resendLimit, h(async (req, res) => {
  let d;
  try { d = jwt.verify(req.body?.otpToken, process.env.JWT_SECRET); if (d.purpose !== "otp") throw 0; }
  catch { return res.status(401).json({ message: "Verification expired. Please sign in again." }); }
  const [user, otp, info] = [await User.findById(d.id), await Otp.findById(d.oid), await clientInfo(req)];
  if (!user || !otp) return res.status(400).json({ message: "Please sign in again." });
  const wait = RESEND_SECONDS - (Date.now() - otp.sentAt) / 1000;
  if (wait > 0) return res.status(429).json({ message: `Wait ${Math.ceil(wait)} seconds before requesting a new code.` });
  await sendOtp(user, info, otp.method, otp.reasons, otp);
  res.json({ ok: true });
}));

r.post("/logout", auth, h(async (req, res) => {
  await Session.updateOne({ _id: req.sid }, { revoked: true });
  res.json({ ok: true });
}));

r.get("/me", auth, h(async (req, res) => {
  const u = await User.findById(req.uid);
  if (!u || u.disabled) return res.status(401).json({ message: "Please sign in again" });
  await ensureUsername(u);
  res.json(pub(await syncPlan(u)));
}));

// Theme (auto / light / dark) is saved in the profile so it follows the user across devices
r.put("/theme", auth, h(async (req, res) => {
  const theme = req.body?.theme;
  if (!["auto", "light", "dark"].includes(theme)) return res.status(400).json({ message: "Invalid theme" });
  await User.findByIdAndUpdate(req.uid, { theme });
  res.json({ theme });
}));

export default r;
