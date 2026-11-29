import crypto from "crypto";
import { UAParser } from "ua-parser-js";
import { User, Device, Session, LoginLog, Otp } from "./models.js";
import { sign } from "./middleware.js";
import { sendMail } from "./mailer.js";
import { otpEmail } from "./emailTemplates.js";
import { syncPlan } from "./billing.js";

const PRIVATE = /^(::1|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
let myIp = { v: null, t: 0 };

// Public IP: behind a proxy use the forwarded IP. On localhost the server's own public IP is the user's IP.
async function publicIp(req) {
  let ip = (req.ip || req.socket.remoteAddress || "").replace(/^::ffff:/, "");
  if (!PRIVATE.test(ip) && ip) return ip;
  if (process.env.NODE_ENV === "production" || process.env.GEO_LOOKUP === "off") return ip || "unknown";
  if (myIp.v && Date.now() - myIp.t < 6e5) return myIp.v;
  try { myIp = { v: (await (await fetch("https://api64.ipify.org", { signal: AbortSignal.timeout(3000) })).text()).trim(), t: Date.now() }; return myIp.v; }
  catch { return ip || "unknown"; }
}

async function geo(ip) {
  if (process.env.GEO_LOOKUP === "off") return { city: "Unknown", region: "", country: "", location: "" }; // no outside lookups (offline development, tests)
  try {
    const d = await (await fetch(`https://ipwho.is/${ip}`, { signal: AbortSignal.timeout(3000) })).json();
    if (d.success) return { city: d.city || "Unknown", region: d.region || "", country: d.country || "", location: `${d.latitude}, ${d.longitude} (approx.)` };
  } catch {}
  return { city: "Unknown", region: "", country: "", location: "" };
}

// Browser, OS, device type/model, IP and approximate location of this request
export async function clientInfo(req) {
  const ua = new UAParser(req.headers["user-agent"] || "").getResult();
  const ip = await publicIp(req);
  const t = ua.device.type;
  return {
    deviceId: String(req.headers["x-device-id"] || "").slice(0, 64) || "unknown",
    ip, ...(await geo(ip)),
    browser: `${ua.browser.name || "Unknown"} ${ua.browser.version || ""}`.trim(),
    os: `${ua.os.name || "Unknown"} ${ua.os.version || ""}`.trim(),
    deviceType: t === "mobile" ? "Mobile" : t === "tablet" ? "Tablet" : "Desktop",
    deviceModel: [ua.device.vendor, ua.device.model].filter(Boolean).join(" "),
  };
}

// Same as clientInfo without the location lookup (faster, used for download audit records)
export async function lightInfo(req) {
  const ua = new UAParser(req.headers["user-agent"] || "").getResult(), t = ua.device.type;
  return {
    deviceId: String(req.headers["x-device-id"] || "").slice(0, 64) || "unknown", ip: await publicIp(req),
    browser: `${ua.browser.name || "Unknown"} ${ua.browser.version || ""}`.trim(), os: `${ua.os.name || "Unknown"} ${ua.os.version || ""}`.trim(),
    deviceType: t === "mobile" ? "Mobile" : t === "tablet" ? "Tablet" : "Desktop", deviceModel: [ua.device.vendor, ua.device.model].filter(Boolean).join(" "),
  };
}

const place = (i) => `${i.city}|${i.region}`;
const pick = ({ ip, browser, os, deviceType, deviceModel, city, region, country, location }) => ({ ip, browser, os, deviceType, deviceModel, city, region, country, location });

export const logLogin = (user, email, info, method, status, reason = "") =>
  LoginLog.create({ user: user?._id, email, method, status, reason, ...pick(info) }).catch(() => {});

// Reasons why OTP is required (empty list = no OTP needed)
export async function otpReasons(user, info) {
  const dev = await Device.findOne({ user: user._id, deviceId: info.deviceId });
  const r = [];
  if (!dev) r.push("New browser or device");
  else if (!dev.trustedUntil || dev.trustedUntil < new Date()) r.push("This browser is not marked as trusted");
  if (!user.knownIps.includes(info.ip)) r.push("New IP address");
  if (!user.knownPlaces.includes(place(info))) r.push("Different city or state");
  return r;
}

// After OTP (or first sign-up): remember device, IP and place; optionally trust the device
export async function markVerified(user, info, trust) {
  const days = user.trustDays || +process.env.TRUST_DAYS || 30;
  await Device.findOneAndUpdate(
    { user: user._id, deviceId: info.deviceId },
    { ...pick(info), lastUsed: new Date(), ...(trust ? { trustedUntil: new Date(Date.now() + days * 864e5) } : {}) },
    { upsert: true, setDefaultsOnInsert: true });
  await User.updateOne({ _id: user._id }, { $addToSet: { knownIps: info.ip, knownPlaces: place(info) } });
}

export async function startSession(user, info) {
  await syncPlan(user); // expired plans become Free
  const s = await Session.create({ user: user._id, deviceId: info.deviceId, lastSeen: new Date(), ...pick(info) });
  return sign(user, s._id);
}

// OTPs are stored only as an HMAC (keyed with JWT_SECRET). The plain code exists only in the email.
const hash = (c) => crypto.createHmac("sha256", process.env.JWT_SECRET).update(String(c)).digest("hex");
const mask = (e) => e.replace(/^(.{2}).*(@.*)$/, "$1***$2");
const APP = () => process.env.APP_NAME || "YouTube";
export const OTP_MINUTES = 10;

// Generates the code, stores its hash and e-mails it. If the e-mail cannot be sent the OTP is discarded and an
// error is thrown (HTTP 503), so the user is never told "code sent" when nothing was delivered.
export async function sendOtp(user, info, method, reasons, existing) {
  const code = String(crypto.randomInt(100000, 1000000));
  const data = { codeHash: hash(code), attempts: 0, sentAt: new Date(), expiresAt: new Date(Date.now() + OTP_MINUTES * 60e3), deviceId: info.deviceId, method, reasons };
  const prev = existing ? existing.toObject() : null;
  const otp = existing ? Object.assign(existing, data) : new Otp({ user: user._id, ...data });
  await otp.save();
  try {
    const mail = otpEmail({ name: user.name, code, minutes: OTP_MINUTES, purpose: method === "register" ? "register" : "login", reasons, info });
    await sendMail({ to: user.email, ...mail });
  } catch (e) {
    if (prev) await Otp.updateOne({ _id: otp._id }, { codeHash: prev.codeHash, attempts: prev.attempts, sentAt: prev.sentAt, expiresAt: prev.expiresAt }); // keep the old code usable
    else await Otp.deleteOne({ _id: otp._id });
    throw e;
  }
  return { otp, masked: mask(user.email) };
}

export const checkOtp = (otp, code) => {
  const a = Buffer.from(otp.codeHash || "", "hex"), b = Buffer.from(hash(String(code || "").trim()), "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};
