// End-to-end API test: real MongoDB, real HTTP, real SMTP (a local mail server captures the actual e-mails),
// and a local mock of the translation providers. Needs a running MongoDB (MONGO_URI, default 127.0.0.1:27017).
// Run:  npm test      (or: node test/api.test.js)
import { spawn, execFileSync } from "child_process";
import http from "http";
import net from "net";
import fs from "fs";
import os from "os";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import mongoose from "mongoose";
import { SMTPServer } from "smtp-server";
import { simpleParser } from "mailparser";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MONGO = process.env.MONGO_URI_BASE || "mongodb://127.0.0.1:27017";
const DB = "yt_test_" + Date.now();
const SECRET = "test_secret_" + crypto.randomBytes(24).toString("hex");
const UPLOADS = fs.mkdtempSync(path.join(os.tmpdir(), "yt-uploads-"));
const DEVICE = { "x-device-id": "test-device-1" };
const hasFF = (() => { try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); execFileSync("ffprobe", ["-version"], { stdio: "ignore" }); return true; } catch { return false; } })();
const hasEnc = (n) => { try { return execFileSync("ffmpeg", ["-hide_banner", "-encoders"]).toString().includes(n); } catch { return false; } };
// small REAL videos (ffmpeg is needed to make them; the ffmpeg tests are skipped when it is not installed)
const mk = (name, size, v = ["-c:v", "libx264", "-pix_fmt", "yuv420p"]) => { const f = path.join(os.tmpdir(), `${name}-${Date.now()}.mp4`); execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `testsrc=duration=2:size=${size}:rate=25`, "-f", "lavfi", "-i", "sine=frequency=440:duration=2", "-shortest", ...v, "-c:a", "aac", f]); return fs.readFileSync(f); };
const dims = (buf) => { const f = path.join(os.tmpdir(), `probe-${Date.now()}-${Math.random()}.mp4`); fs.writeFileSync(f, buf); const o = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", f]).toString().trim().split(","); fs.unlinkSync(f); return o.map(Number); };

let pass = 0, fail = 0;
const ok = (c, name, extra) => { c ? pass++ : fail++; console.log(c ? "PASS" : "FAIL", name, !c && extra !== undefined ? "-> " + JSON.stringify(extra).slice(0, 300) : ""); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((res) => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => res(p)); }); });

// ---------- local SMTP server that keeps every e-mail ----------
const mails = [];
const smtpPort = await freePort();
await new Promise((res) => new SMTPServer({
  authOptional: true, allowInsecureAuth: true, disabledCommands: ["STARTTLS"],
  onAuth: (a, _s, cb) => (a.username === "mailer@test.local" && a.password === "apppasswordok" ? cb(null, { user: a.username }) : cb(new Error("Invalid login"))),
  onData: (stream, _s, cb) => simpleParser(stream).then((m) => { mails.push({ to: m.to.text, subject: m.subject, text: m.text, html: m.html || "", from: m.from?.text || "", headers: m.headers }); cb(); }),
}).listen(smtpPort, "127.0.0.1", res));
const codeFor = async (to, from = 0) => {
  for (let i = 0; i < 60; i++) { const m = mails.slice(from).find((x) => x.to.includes(to)); if (m) return { code: /\b(\d{6})\b/.exec(m.text)?.[1], mail: m }; await sleep(100); }
  return {};
};

// ---------- mock translation providers ----------
const mock = { web: "ok", memory: "ok", gemini: "ok", calls: [] };
const mockPort = await freePort();
http.createServer((req, res) => {
  const u = new URL(req.url, "http://x"); let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const q = req.method === "POST" ? new URLSearchParams(body).get("q") : u.searchParams.get("q");
    mock.calls.push({ path: u.pathname, method: req.method, queryHasQ: u.searchParams.has("q"), bodyLen: body.length, qLen: q?.length });
    const send = (code, data) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(data)); };
    if (u.pathname.includes(":generateContent")) {
      mock.calls.push({ path: "/gemini", key: req.headers["x-goog-api-key"], body });
      if (mock.gemini === "fail") return send(503, { error: 1 });
      if (mock.gemini === "blocked") return send(200, { candidates: [{ finishReason: "SAFETY" }] });
      return send(200, { candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ translation: "[GEM] " + /<comment>\n([\s\S]*)\n<\/comment>/.exec(JSON.parse(body).contents[0].parts[0].text)[1], detected_language: "ta" }) }] } }] });
    }
    if (u.pathname === "/web") return mock.web === "fail" ? send(500, { e: 1 }) : send(200, [[["[EN] " + q, q]], null, "ta"]);
    if (u.pathname === "/memory") {
      if (mock.memory === "fail") return send(500, {});
      if (mock.memory === "warn") return send(200, { responseStatus: 200, responseData: { translatedText: "MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY" } });
      return send(200, { responseStatus: 200, responseData: { translatedText: "[MM] " + q } });
    }
    send(404, {});
  });
}).listen(mockPort, "127.0.0.1");

// ---------- start / stop the real server ----------
const baseEnv = () => ({
  PATH: process.env.PATH, PORT: "", MONGO_URI: `${MONGO}/${DB}`, JWT_SECRET: SECRET, CLIENT_URL: "http://localhost:5173", ADMIN_EMAIL: "admin@example.com",
  GEO_LOOKUP: "off", UPLOAD_DIR: UPLOADS, SMTP_HOST: "127.0.0.1", SMTP_PORT: String(smtpPort), SMTP_USER: "mailer@test.local", SMTP_PASS: "apppa ssword ok", MAIL_MODE: "", MAIL_FROM: "", NODE_ENV: "",
  TRANSLATE_WEB_URL: `http://127.0.0.1:${mockPort}/web`, TRANSLATE_MYMEMORY_URL: `http://127.0.0.1:${mockPort}/memory`, GOOGLE_TRANSLATE_API_KEY: "", GEMINI_API_KEY: "", GEMINI_API_URL: `http://127.0.0.1:${mockPort}/gemini`, OTP_EVERY_LOGIN: "", COMMENT_EDIT_MINUTES: "15",
});
async function start(env = {}, db = DB) {
  const port = await freePort(), e = { ...baseEnv(), ...env, PORT: String(port) };
  e.MONGO_URI = `${MONGO}/${db}`;
  const p = spawn("node", ["index.js"], { cwd: ROOT, env: e }); let log = "";
  p.stdout.on("data", (d) => (log += d)); p.stderr.on("data", (d) => (log += d));
  for (let i = 0; i < 100 && !log.includes("API running") && p.exitCode === null; i++) await sleep(100);
  return { port, base: `http://127.0.0.1:${port}/api`, proc: p, logs: () => log, stop: () => new Promise((r) => { if (p.exitCode !== null) return r(); p.once("exit", r); p.kill(); }) };
}

let S = await start();
const call = async (method, p, { token, body, headers, raw, srv = S } = {}) => {
  const isForm = body instanceof FormData;
  const r = await fetch(srv.base + p, { method, headers: { ...DEVICE, ...(body && !isForm ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: "Bearer " + token } : {}), ...headers }, body: body ? (isForm ? body : JSON.stringify(body)) : undefined });
  if (raw) return r;
  const text = await r.text(); let j = {}; try { j = JSON.parse(text); } catch {}
  return { status: r.status, j, text, headers: r.headers };
};
const form = (fields, files = {}) => { const f = new FormData(); Object.entries(fields).forEach(([k, v]) => f.append(k, v)); Object.entries(files).forEach(([k, [buf, name, type]]) => f.append(k, new Blob([buf], { type }), name)); return f; };

mongoose.set("strictQuery", true);
await mongoose.connect(`${MONGO}/${DB}`);
const M = await import("../models.js");

// ======================= 1. REGISTRATION + REAL E-MAIL OTP =======================
console.log("\n== Registration, e-mail OTP, verification ==");
ok((await call("GET", "/health")).j.ok, "server is up");
let r = await call("POST", "/auth/register", { body: { name: "Asha Test", email: "asha@example.com", password: "short" } });
ok(r.status === 400, "weak password is rejected", r.j);
r = await call("POST", "/auth/register", { body: { name: { $gt: "" }, email: { $ne: null }, password: "password123" } });
ok(r.status === 400, "object (NoSQL injection style) input is rejected, not a 500", r.status);

let before = mails.length;
r = await call("POST", "/auth/register", { body: { name: "Asha Test", email: "asha@example.com", password: "password123", role: "admin" } });
ok(r.status === 200 && r.j.otpRequired === true, "register asks for an OTP", r.j);
ok(!r.j.token, "no session token before the e-mail is verified");
let { code, mail } = await codeFor("asha@example.com", before);
ok(!!code && mail.to.includes("asha@example.com"), "OTP e-mail was really delivered to the user's address via SMTP");
ok(!r.text.includes(code), "OTP is not in the HTTP response");
ok(!mail.subject.includes(code), "OTP is not in the e-mail subject");
ok(mail.html.includes(`>${code}<`) && /expires in <b>10 minutes/.test(mail.html) && mail.text.includes(code), "e-mail has an HTML version (code box, expiry) and a plain-text version");
ok(/"YouTube"/.test(mail.from) && mail.headers.get("auto-submitted") === "auto-generated", "e-mail shows the app name as sender and is marked automatic", mail.from);
ok(!S.logs().includes(code), "OTP is not written to the server log");
const tokenRegister = r.j.otpToken;
let doc = await M.Otp.findOne().sort("-createdAt");
ok(doc && doc.codeHash !== code && /^[a-f0-9]{64}$/.test(doc.codeHash), "OTP is stored only as a hash");
const u1doc = await M.User.findOne({ email: "asha@example.com" });
ok(u1doc.password.startsWith("$2") && !u1doc.emailVerified && u1doc.role === "user", "password is bcrypt-hashed, account unverified, role is user (role in body ignored)");

r = await call("POST", "/auth/login", { body: { email: "asha@example.com", password: "password123" } });
ok(r.status === 200 && r.j.otpRequired && !r.j.token, "unverified account cannot sign in without an OTP", r.j);

// wrong codes, attempt limit
for (let i = 1; i <= 4; i++) { r = await call("POST", "/auth/verify-otp", { body: { otpToken: tokenRegister, code: "000000" } }); }
ok(r.status === 400 && /1 attempt left/.test(r.j.message), "wrong code shows attempts left", r.j);
r = await call("POST", "/auth/verify-otp", { body: { otpToken: tokenRegister, code: "000000" } });
ok(r.status === 400 && /Too many/.test(r.j.message), "5th wrong attempt locks the code", r.j);
r = await call("POST", "/auth/verify-otp", { body: { otpToken: tokenRegister, code } });
ok(r.status === 429, "even the correct code is refused after the limit", r.status);
r = await call("POST", "/auth/resend-otp", { body: { otpToken: tokenRegister } });
ok(r.status === 429 && /Wait \d+ seconds/.test(r.j.message), "resend has a cooldown", r.j);
await M.Otp.updateMany({}, { sentAt: new Date(Date.now() - 60e3) });
before = mails.length;
r = await call("POST", "/auth/resend-otp", { body: { otpToken: tokenRegister } });
ok(r.status === 200, "resend works after the cooldown", r.j);
const second = await codeFor("asha@example.com", before);
ok(!!second.code && second.mail.to.includes("asha@example.com"), "a new e-mail with a code arrived after resend");
r = await call("POST", "/auth/verify-otp", { body: { otpToken: tokenRegister, code: second.code, trustDevice: true } });
ok(r.status === 201 && !!r.j.token && r.j.user.role === "user", "correct OTP verifies the e-mail and signs in", r.j);
const T1 = r.j.token;
ok(!JSON.stringify(r.j).includes("password") && !JSON.stringify(r.j).includes("codeHash"), "sign-in response contains no password or OTP data");
ok((await M.User.findOne({ email: "asha@example.com" })).emailVerified === true, "account is marked verified");
let me = await call("GET", "/auth/me", { token: T1 });
ok(me.j.email === "asha@example.com" && !("password" in me.j), "/auth/me returns profile without password", me.j);

// expiry
r = await call("POST", "/auth/login", { body: { email: "asha@example.com", password: "password123" }, headers: { "x-device-id": "other-device" } });
ok(r.j.otpRequired, "new device asks for OTP");
await M.Otp.updateMany({}, { expiresAt: new Date(Date.now() - 1000) });
r = await call("POST", "/auth/verify-otp", { body: { otpToken: r.j.otpToken, code: "123456" }, headers: { "x-device-id": "other-device" } });
ok(r.status === 400 && /expired/.test(r.j.message), "expired OTP is rejected", r.j);
r = await call("POST", "/auth/login", { body: { email: "asha@example.com", password: "password123" } });
ok(r.status === 200 && !!r.j.token && !r.j.otpRequired, "trusted browser signs in without OTP (as designed)", r.j);

// rate limit on login
let last; for (let i = 0; i < 11; i++) last = await call("POST", "/auth/login", { body: { email: "nobody@example.com", password: "wrongpass" } });
ok(last.status === 429, "login is rate limited after repeated failures", last.status);

// ======================= 2. ROLES / ADMIN SECURITY =======================
console.log("\n== Admin / user separation ==");
const signUp = async (name, email, extra = {}) => {
  const b = mails.length;
  const a = await call("POST", "/auth/register", { body: { name, email, password: "password123", ...extra } });
  const { code } = await codeFor(email, b);
  const v = await call("POST", "/auth/verify-otp", { body: { otpToken: a.j.otpToken, code, trustDevice: true } });
  return v.j;
};
const u2 = await signUp("Bala Test", "bala@example.com", { role: "admin" });
ok(u2.user.role === "user", "registering with role:admin in the body does not create an admin");
const T2 = u2.token;
ok((await call("GET", "/admin/stats")).status === 401, "admin API without a token -> 401");
ok((await call("GET", "/admin/stats", { token: T2 })).status === 403, "admin API as normal user -> 403");
ok((await call("GET", "/admin/users", { token: T2 })).status === 403, "admin user list as normal user -> 403");
ok((await call("POST", `/admin/users/${u2.user.id}/disable`, { token: T2 })).status === 403, "normal user cannot suspend users");
await call("PUT", "/auth/theme", { token: T2, body: { theme: "dark", role: "admin" } });
ok((await call("GET", "/auth/me", { token: T2 })).j.role === "user", "role cannot be changed through any API request");
ok((await call("GET", "/comments/admin/reports", { token: T2 })).status === 403, "comment moderation API as normal user -> 403");
ok((await call("GET", "/downloads/audit", { token: T2 })).status === 403, "download audit as normal user -> 403");

const adm = await signUp("Site Admin", "admin@example.com");
ok(adm.user.role === "admin", "ADMIN_EMAIL account becomes admin only after OTP verification");
const TA = adm.token;
let stats = await call("GET", "/admin/stats", { token: TA });
ok(stats.status === 200 && stats.j.users >= 3 && stats.j.admins === 1, "admin dashboard stats", stats.j);
let users = await call("GET", "/admin/users", { token: TA });
ok(users.status === 200 && !/password|codeHash/i.test(users.text), "admin user list never contains passwords", users.status);
before = mails.length;
r = await call("POST", "/auth/login", { body: { email: "admin@example.com", password: "password123" } });
ok(r.j.otpRequired === true && /Administrator/.test(r.j.reasons.join()), "admin must enter an OTP on every sign-in, even on a trusted browser", r.j);
const adminCode = await codeFor("admin@example.com", before);
r = await call("POST", "/auth/verify-otp", { body: { otpToken: r.j.otpToken, code: adminCode.code } });
ok(r.status === 200 && r.j.user.role === "admin", "admin signs in after OTP");
ok((await call("POST", `/admin/users/${adm.user.id}/disable`, { token: TA })).status === 400, "admin cannot suspend self");

// ======================= 3. VIDEO UPLOAD + PLAYBACK =======================
console.log("\n== Video upload, storage, streaming ==");
const bytes = hasFF ? mk("base", "640x360") : crypto.randomBytes(300_000), jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), crypto.randomBytes(2000)]);
r = await call("POST", "/videos", { token: T1, body: form({ title: "bad" }, { video: [Buffer.from("hello"), "notes.txt", "text/plain"] }) });
ok(r.status === 400 && /Unsupported video format/.test(r.j.message), "non-video upload gives a clear error", r.j);
r = await call("POST", "/videos", { token: T1, body: form({ title: "x" }) });
ok(r.status === 400, "upload without a file is rejected", r.j);
r = await call("POST", "/videos", { body: form({ title: "x" }, { video: [bytes, "a.mp4", "video/mp4"] }) });
ok(r.status === 401, "upload requires sign-in");
r = await call("POST", "/videos", { token: T1, body: form({ title: "Demo clip", description: "a zebra crossing the road", duration: "8", category: "Music" }, { video: [bytes, "demo.mp4", "video/mp4"], thumbnail: [jpg, "t.jpg", "image/jpeg"] }) });
const V = r.j;
ok(r.status === 201 && V._id && V.available === true && V.thumb === true && V.category === "Music", "upload saves the video, thumbnail and metadata", r.j);
ok(!("file" in V) && !("mime" in V), "internal file names are not exposed");
ok(fs.readdirSync(UPLOADS).length === 2, "video and thumbnail are on disk");
const L = (q = "") => call("GET", "/videos" + q);
ok((await L()).j.some((v) => v._id === V._id), "video appears in the home list");
ok((await L("?q=demo")).j.length === 1, "search by title");
ok((await L("?q=zebra")).j.length === 1, "search by description keyword");
ok((await L("?q=Asha")).j.length === 1, "search by channel name");
ok((await L("?q=demo%20asha")).j.length === 1 && (await L("?q=demo%20nonsense")).j.length === 0, "multi-word search needs every word");
ok((await L("?q=qqqqzzzz")).j.length === 0, "search with no match returns an empty list");
ok((await L("?category=Music")).j.length === 1 && (await L("?category=Gaming")).j.length === 0, "category filter");
// Videos and Shorts are separated by the type the uploader chose, never by length
ok(V.type === "video" && (await L("?kind=shorts")).j.length === 0, "an upload without a type is a normal video and is not listed as a Short (even if it is short)");
r = await call("POST", "/videos", { token: T1, body: form({ title: "bad type", type: "movie" }, { video: [bytes, "a.mp4", "video/mp4"] }) });
ok(r.status === 400, "an unknown upload type is rejected", r.j);
r = await call("POST", "/videos", { token: T1, body: form({ title: "wide short", type: "short", width: "640", height: "360" }, { video: [bytes, "a.mp4", "video/mp4"] }) });
ok(r.status === 400 && /vertical/i.test(r.j.message), "a horizontal video is rejected as a Short", r.j);
r = await call("PUT", `/videos/${V._id}`, { token: T1, body: { type: "short" } });
ok(r.status === 200 && r.j.type === "short", "owner can change the type to short");
ok((await L("?kind=shorts")).j.some((v) => v._id === V._id) && !(await L()).j.some((v) => v._id === V._id), "a Short is listed only under Shorts, not in the home list");
r = await call("PUT", `/videos/${V._id}`, { token: T1, body: { type: "video" } });
ok((await L()).j.some((v) => v._id === V._id) && (await L("?kind=shorts")).j.length === 0, "a Video is listed only in the home list, not under Shorts");

const stream = (q = "", h = {}) => fetch(`${S.base}/videos/${V._id}/stream${q}`, { headers: h });
let s = await stream();
let buf = Buffer.from(await s.arrayBuffer());
ok(s.status === 200 && s.headers.get("content-type") === "video/mp4" && s.headers.get("accept-ranges") === "bytes" && buf.equals(bytes), "full stream: 200, video/mp4, byte-exact");
s = await stream("", { Range: "bytes=0-1023" }); buf = Buffer.from(await s.arrayBuffer());
ok(s.status === 206 && s.headers.get("content-range") === `bytes 0-1023/${bytes.length}` && buf.equals(bytes.subarray(0, 1024)), "Range 0-1023 -> 206 with Content-Range");
s = await stream("", { Range: "bytes=1000-" }); buf = Buffer.from(await s.arrayBuffer());
ok(s.status === 206 && buf.equals(bytes.subarray(1000)), "open-ended Range (seeking)");
s = await stream("", { Range: "bytes=-500" }); buf = Buffer.from(await s.arrayBuffer());
ok(s.status === 206 && buf.equals(bytes.subarray(bytes.length - 500)), "suffix Range (-500)");
s = await stream("", { Range: "bytes=999999999-" }); await s.arrayBuffer();
ok(s.status === 416, "out-of-range request -> 416");
s = await stream("", { Range: "bytes=abc" }); await s.arrayBuffer();
ok(s.status === 416, "garbage Range header -> 416, server stays up");
s = await fetch(`${S.base}/videos/${V._id}/stream`, { method: "HEAD" });
ok(s.status === 200 && s.headers.get("content-length") === String(bytes.length), "HEAD request");
s = await stream(`?t=${T1}`);
ok(s.status === 200, "stream accepts the token in ?t= (needed by the <video> tag)"); await s.arrayBuffer();
s = await fetch(`${S.base}/videos/${V._id}/thumb`);
ok(s.status === 200 && s.headers.get("content-type").startsWith("image/jpeg"), "thumbnail is served"); await s.arrayBuffer();
ok((await call("GET", `/videos/${V._id}/access`)).j.allowed === true, "access check: allowed");

// premium gate
r = await call("POST", "/videos", { token: T1, body: form({ title: "Premium film", duration: "100", premium: "true" }, { video: [bytes, "p.mp4", "video/mp4"] }) });
const P = r.j;
ok((await fetch(`${S.base}/videos/${P._id}/stream`)).status === 403, "premium video: guest gets 403 with a clear code");
ok((await fetch(`${S.base}/videos/${P._id}/stream?t=${T2}`)).status === 403, "premium video: Free user gets 403");
s = await fetch(`${S.base}/videos/${P._id}/stream?t=${T1}`); await s.arrayBuffer();
ok(s.status === 200, "premium video: owner can watch");

// views
r = await call("POST", `/videos/${V._id}/view`, { token: T2 });
let r2 = await call("POST", `/videos/${V._id}/view`, { token: T2 });
ok(r.j.counted === true && r2.j.counted === false, "a refresh does not count the same view twice");

// like / dislike / watch later / history
r = await call("POST", `/videos/${V._id}/react`, { token: T2, body: { type: "like" } });
ok(r.j.likes === 1 && r.j.myReaction === "like", "like", r.j);
ok((await call("GET", "/videos/liked", { token: T2 })).j.length === 1, "Liked videos list");
r = await call("POST", `/videos/${V._id}/react`, { token: T2, body: { type: "dislike" } });
ok(r.j.likes === 0 && r.j.dislikes === 1 && r.j.myReaction === "dislike", "dislike replaces like", r.j);
r = await call("POST", `/videos/${V._id}/react`, { token: T2, body: { type: "none" } });
ok(r.j.likes === 0 && r.j.dislikes === 0 && r.j.myReaction === null, "reaction can be removed", r.j);
ok((await call("POST", `/videos/${V._id}/react`, { body: { type: "like" } })).status === 401, "like requires sign-in");
ok((await call("POST", `/videos/${V._id}/watch-later`, { token: T2 })).j.saved === true && (await call("GET", "/videos/watch-later", { token: T2 })).j.length === 1, "Watch later: save and list");
ok((await call("POST", `/videos/${V._id}/watch-later`, { token: T2 })).j.saved === false && (await call("GET", "/videos/watch-later", { token: T2 })).j.length === 0, "Watch later: remove");
await call("PUT", `/videos/${V._id}/progress`, { token: T2, body: { position: 42, completed: false, watched: 5 } });
r = await call("GET", "/videos/history", { token: T2 });
ok(r.j.length === 1 && r.j[0].position === 42, "History lists watched videos with position", r.j);
await call("DELETE", `/videos/history/${V._id}`, { token: T2 });
ok((await call("GET", "/videos/history", { token: T2 })).j.length === 0, "History: remove one");

// subscribe
r = await call("POST", `/channels/${u1doc._id}/subscribe`, { token: T2 });
ok(r.j.subscribed === true && r.j.subscribers === 1, "subscribe", r.j);
ok((await call("POST", `/channels/${u1doc._id}/subscribe`, { token: T1 })).status === 400, "cannot subscribe to your own channel");
ok((await call("GET", "/videos/subscriptions", { token: T2 })).j.some((v) => v._id === V._id), "Subscriptions feed shows the channel's videos");
ok((await call("GET", "/channels/subscribed", { token: T2 })).j.length === 1, "list of subscribed channels");
ok((await call("GET", `/videos/${V._id}`, { token: T2 })).j.subscribed === true, "watch page knows the subscription state");
ok((await call("GET", `/channels/${u1doc._id}`)).j.videoCount === 2, "channel page data");
r = await call("POST", `/channels/${u1doc._id}/subscribe`, { token: T2 });
ok(r.j.subscribed === false && r.j.subscribers === 0, "unsubscribe", r.j);

// playlists
r = await call("POST", "/playlists", { token: T2, body: { name: "Favourites" } });
const PL = r.j._id;
ok(r.status === 201 && PL, "create playlist");
ok((await call("POST", `/playlists/${PL}/videos`, { token: T2, body: { videoId: V._id } })).j.has === true, "add video to playlist");
ok((await call("GET", `/playlists/for/${V._id}`, { token: T2 })).j[0].has === true, "playlist menu knows the video is inside");
ok((await call("GET", `/playlists/${PL}`, { token: T2 })).j.videos.length === 1, "open playlist");
ok((await call("GET", `/playlists/${PL}`, { token: T1 })).status === 404, "other users cannot open someone's playlist");
ok((await call("DELETE", `/playlists/${PL}`, { token: T2 })).j.ok, "delete playlist");

// edit / delete permissions
ok((await call("PUT", `/videos/${V._id}`, { token: T2, body: { title: "hacked" } })).status === 403, "other users cannot edit your video");
ok((await call("PUT", `/videos/${V._id}`, { token: T1, body: { title: "Demo clip (edited)" } })).j.title === "Demo clip (edited)", "owner edits title");
ok((await call("DELETE", `/videos/${V._id}`, { token: T2 })).status === 403, "other users cannot delete your video");

// ======================= 4. COMMENTS + TRANSLATION =======================
console.log("\n== Comments and translation ==");
ok((await call("POST", "/comments", { body: { video: V._id, text: "hello" } })).status === 401, "commenting requires sign-in");
r = await call("POST", "/comments", { token: T1, body: { video: V._id, text: "This is a great video, thank you for sharing it." } });
const C1 = r.j;
ok(r.status === 201 && C1.user.name === "Asha Test" && C1.user.username && C1.createdAt && C1.mine, "comment is saved and returned with user name, username and time", r.j);
r = await call("POST", "/comments", { token: T1, body: { video: V._id, text: "This is a great video, thank you for sharing it." } });
ok(r.status === 422 || r.status === 429, "duplicate comment is blocked", r.j);
await sleep(2100);
r = await call("POST", "/comments", { token: T2, body: { video: V._id, parent: C1.id, text: "I agree, the second half was very useful." } });
ok(r.status === 201, "reply is saved", r.j);
let list = await call("GET", `/comments?video=${V._id}`, { token: T1 });
ok(list.j.count === 2 && list.j.comments[0].replies.length === 1, "comments and replies are listed", list.j);
r = await call("PUT", `/comments/${C1.id}`, { token: T1, body: { text: "Edited: really great video, thanks.", version: 0 } });
ok(r.j.edited === true && r.j.text.startsWith("Edited"), "author edits own comment", r.j);
ok((await call("PUT", `/comments/${C1.id}`, { token: T2, body: { text: "nope nope nope", version: 1 } })).status === 403, "others cannot edit your comment");
ok((await call("DELETE", `/comments/${C1.id}`, { token: T2 })).status === 403, "others cannot delete your comment");

// translation: insert comments directly so the flood limit does not slow the test
const mkComment = (text, user = u1doc._id) => M.Comment.create({ video: V._id, user, text, norm: text.toLowerCase() + Math.random(), script: "Tamil" });
const ta1 = await mkComment("இது ஒரு சோதனை கருத்து");
ok((await call("POST", `/comments/${ta1.id}/translate`, { body: { lang: "en" } })).status === 401, "translate requires sign-in");
ok((await call("POST", `/comments/${ta1.id}/translate`, { token: T2, body: { lang: "xx" } })).status === 400, "unsupported language is rejected");
mock.calls.length = 0;
r = await call("POST", `/comments/${ta1.id}/translate`, { token: T2, body: { lang: "en" } });
ok(r.status === 200 && r.j.text === "[EN] இது ஒரு சோதனை கருத்து" && r.j.text !== "இது ஒரு சோதனை கருத்து" && r.j.detected === "ta", "translation returns the provider's translated text (not the original)", r.j);
ok(mock.calls[0].method === "POST" && !mock.calls[0].queryHasQ, "text is sent in the request body, not the URL");
const n = mock.calls.length;
r = await call("POST", `/comments/${ta1.id}/translate`, { token: T2, body: { lang: "en" } });
ok(r.status === 200 && mock.calls.length === n, "second request is served from the cache");
const longTa = await mkComment("தமிழ் ".repeat(160).trim());
mock.calls.length = 0;
r = await call("POST", `/comments/${longTa.id}/translate`, { token: T2, body: { lang: "en" } });
ok(r.status === 200 && mock.calls[0].qLen > 900 && mock.calls[0].bodyLen > 5000 && mock.calls[0].method === "POST" && !mock.calls[0].queryHasQ, "long Tamil comment (URL would overflow) is translated through the body", { st: r.status, c: mock.calls[0] });
mock.web = "fail";
const ta2 = await mkComment("வணக்கம் நண்பர்களே");
r = await call("POST", `/comments/${ta2.id}/translate`, { token: T2, body: { lang: "en" } });
ok(r.status === 200 && r.j.text.startsWith("[MM]"), "falls back to the second provider when the first fails", r.j);
mock.memory = "warn";
const ta3 = await mkComment("நன்றி மிக்க நன்றி");
r = await call("POST", `/comments/${ta3.id}/translate`, { token: T2, body: { lang: "en" } });
ok(r.status === 502 && r.j.code === "translation" && !r.text.includes("நன்றி") && !/MYMEMORY/.test(r.text), "provider warning text is NOT shown as a translation; user gets a clear error", r.j);
mock.memory = "fail";
r = await call("POST", `/comments/${ta3.id}/translate`, { token: T2, body: { lang: "en" } });
ok(r.status === 502 && /not available/.test(r.j.message) && !r.j.text, "all providers down -> error message, no fake translation", r.j);
ok((await M.Translation.countDocuments({ comment: ta3._id })) === 0, "failed translations are not cached");
mock.web = "ok"; mock.memory = "ok";
const en1 = await mkComment("Thank you very much");
r = await call("POST", `/comments/${en1.id}/translate`, { token: T2, body: { lang: "ta" } });
ok(r.status === 200 && r.j.text.startsWith("[EN]"), "translate into Tamil target works", r.j);


// ======================= 4b. FFMPEG: QUALITIES, THUMBNAILS, PLAN LIMITS =======================
if (!hasFF) console.log("\n(ffmpeg not installed: ffmpeg tests skipped)");
else {
  console.log("\n== ffmpeg: thumbnails, qualities, plan limits ==");
  const waitReady = async (id, token, ms = 90000) => { const t0 = Date.now(); for (;;) { const x = (await call("GET", `/videos/${id}`, { token })).j; if (x.status !== "processing" || Date.now() - t0 > ms) return x; await sleep(300); } };
  const filesBefore = fs.readdirSync(UPLOADS).length;
  // 1280x720 source, wrong duration sent by the browser, no thumbnail sent
  r = await call("POST", "/videos", { token: T1, body: form({ title: "HD clip", duration: "999" }, { video: [mk("hd", "1280x720"), "hd.mp4", "video/mp4"] }) });
  const HD = r.j;
  ok(r.status === 201 && HD.status === "processing", "upload returns at once and processing continues in the background", r.j);
  let x = await waitReady(HD._id, T1);
  ok(x.status === "ready" && x.height === 720, "ffprobe measured the real height (720)", x);
  ok(x.duration >= 1 && x.duration <= 3, "duration comes from ffprobe, not from the browser (sent 999)", x.duration);
  ok(x.thumb === true && (await fetch(`${S.base}/videos/${HD._id}/thumb`)).status === 200, "thumbnail was created by ffmpeg although none was uploaded");
  ok(JSON.stringify(x.qualities.map((q) => q.height)) === "[144,240,360,480,720]", "qualities 144p-720p exist and nothing is upscaled", x.qualities);
  ok(x.maxQuality === 480 && x.qualities.find((q) => q.height === 720).locked && !x.qualities.find((q) => q.height === 480).locked, "Free plan: 720p is locked, 480p is open", x.qualities);
  s = await fetch(`${S.base}/videos/${HD._id}/stream`); buf = Buffer.from(await s.arrayBuffer());
  ok(s.status === 200 && s.headers.get("x-video-quality") === "480" && dims(buf)[1] === 480, "Free plan: default (auto) playback is 480p, a real 480p file", [s.headers.get("x-video-quality"), dims(buf)]);
  const size480 = buf.length;
  s = await fetch(`${S.base}/videos/${HD._id}/stream?q=240`); buf = Buffer.from(await s.arrayBuffer());
  ok(s.status === 200 && dims(buf)[1] === 240 && buf.length < size480, "choosing 240p returns a smaller 240p file");
  s = await fetch(`${S.base}/videos/${HD._id}/stream?q=720`); const lj = await s.json();
  ok(s.status === 403 && lj.code === "quality_locked", "Free plan cannot force 720p through the URL", lj);
  s = await fetch(`${S.base}/videos/${HD._id}/stream?q=999`); await s.arrayBuffer();
  ok(s.status === 404, "unknown quality -> 404");
  s = await fetch(`${S.base}/videos/${HD._id}/stream?q=240`, { headers: { Range: "bytes=100-199" } }); buf = Buffer.from(await s.arrayBuffer());
  ok(s.status === 206 && buf.length === 100, "Range requests work on re-encoded files too");

  // paid plan
  const cara = await signUp("Cara Silver", "cara@example.com");
  await M.Subscription.create({ user: cara.user.id, plan: "silver", period: "monthly", startDate: new Date(Date.now() - 1000), expiryDate: new Date(Date.now() + 30 * 864e5), status: "active", amount: 199, currency: "INR", orderId: "o1", paymentId: "p1", invoiceNo: "INV-T1" });
  x = (await call("GET", `/videos/${HD._id}`, { token: cara.token })).j;
  ok(x.maxQuality === 1080 && x.qualities.every((q) => !q.locked), "Silver plan: every quality is unlocked", x.qualities);
  s = await fetch(`${S.base}/videos/${HD._id}/stream?t=${cara.token}`); buf = Buffer.from(await s.arrayBuffer());
  ok(s.headers.get("x-video-quality") === "720" && dims(buf)[1] === 720, "Silver plan: default playback is the best quality (720p original)");
  s = await fetch(`${S.base}/videos/${HD._id}/stream?q=360&t=${cara.token}`); await s.arrayBuffer();
  ok(s.headers.get("x-video-quality") === "360", "Silver plan can pick a lower quality to save data");

  // downloads follow the plan quality
  r = await call("POST", "/downloads/request", { token: T2, body: { videoId: HD._id } });
  ok(r.status === 200 && !!r.j.path, "download request accepted for a Free user", r.j);
  s = await fetch(S.base + r.j.path); buf = Buffer.from(await s.arrayBuffer());
  ok(s.status === 200 && dims(buf)[1] === 480, "Free plan downloads the 480p file, not the 720p original", dims(buf));

  // portrait (short) video: quality is the short side
  r = await call("POST", "/videos", { token: T1, body: form({ title: "Vertical", duration: "2" }, { video: [mk("v", "360x640"), "v.mp4", "video/mp4"] }) });
  x = await waitReady(r.j._id, T1);
  ok(JSON.stringify(x.qualities.map((q) => q.height)) === "[144,240,360]" && x.height === 360, "portrait video: quality is the short side (144/240/360)", x.qualities);
  const vs = await fetch(`${S.base}/videos/${r.j._id}/stream?q=144`); buf = Buffer.from(await vs.arrayBuffer());
  ok(dims(buf)[0] === 144, "portrait 144p keeps the vertical shape", dims(buf));

  // HEVC: browsers may not play it, so only playable copies are served
  if (hasEnc("libx265")) {
    r = await call("POST", "/videos", { token: T1, body: form({ title: "HEVC clip", duration: "2" }, { video: [mk("h", "640x360", ["-c:v", "libx265", "-pix_fmt", "yuv420p", "-tag:v", "hvc1"]), "h.mp4", "video/mp4"] }) });
    x = await waitReady(r.j._id, T1);
    s = await fetch(`${S.base}/videos/${r.j._id}/stream`); buf = Buffer.from(await s.arrayBuffer());
    ok(x.status === "ready" && x.qualities.every((q) => q.height) && s.status === 200 && execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=codec_name", "-of", "csv=p=0", (fs.writeFileSync("/tmp/hv.mp4", buf), "/tmp/hv.mp4")]).toString().trim() === "h264", "HEVC upload is served as a converted H.264 copy, never the raw HEVC file");
  } else console.log("(libx265 encoder missing: HEVC test skipped)");

  // garbage file
  r = await call("POST", "/videos", { token: T1, body: form({ title: "Not really a video", duration: "5" }, { video: [crypto.randomBytes(5000), "bad.mp4", "video/mp4"] }) });
  x = await waitReady(r.j._id, T1);
  ok(x.status === "failed", "a file ffmpeg cannot read is marked failed", x.status);
  ok(!(await L()).j.some((v) => v._id === r.j._id), "failed uploads are not shown to the public");
  const mine = (await call("GET", "/videos/mine", { token: T1 })).j.find((v) => v._id === r.j._id);
  ok(mine && /could not read|convert/.test(mine.processingError || ""), "owner sees why it failed", mine);

  // reprocess + permissions
  ok((await call("POST", `/videos/${HD._id}/reprocess`, { token: T2 })).status === 403, "only the owner or an admin can reprocess");
  r = await call("POST", `/videos/${HD._id}/reprocess`, { token: T1 });
  x = await waitReady(HD._id, T1);
  ok(r.j.ok && x.status === "ready" && x.qualities.length === 5, "reprocess keeps finished qualities and returns to ready", x.qualities);
  const hdDoc = await M.Video.findById(HD._id);
  ok((await call("DELETE", `/videos/${HD._id}`, { token: T1 })).j.ok && ![hdDoc.file, hdDoc.thumb, ...hdDoc.renditions.map((q) => q.file)].some((f) => fs.existsSync(path.join(UPLOADS, f))), "deleting a video removes every quality file and the thumbnail");
}

// ======================= 5. MISSING FILE, DELETE, RESTART =======================
console.log("\n== Missing file, persistence, delete ==");
const beforeFiles = new Set(fs.readdirSync(UPLOADS));
r = await call("POST", "/videos", { token: T1, body: form({ title: "Ghost", duration: "5" }, { video: [bytes, "ghost.mp4", "video/mp4"] }) });
const G = r.j;
const ghostFile = fs.readdirSync(UPLOADS).find((f) => !beforeFiles.has(f));
fs.unlinkSync(path.join(UPLOADS, ghostFile));
s = await fetch(`${S.base}/videos/${G._id}/stream`); const sj = await s.json();
ok(s.status === 404 && sj.code === "file_missing" && /upload it again/.test(sj.message), "missing file -> 404 with code file_missing (not a generic 500)", sj);
ok((await call("GET", `/videos/${G._id}/access`)).j.reason === "missing", "access check reports the missing file");
ok(!(await L()).j.some((v) => v._id === G._id), "videos with missing files are not listed publicly");
r = await call("GET", "/videos/mine", { token: T1 });
ok(r.j.some((v) => v._id === G._id && v.available === false), "owner still sees it in Your videos, flagged as missing");
ok((await call("GET", "/health")).j.ok, "server is still running after the missing-file request");

await S.stop();
S = await start();
s = await fetch(`${S.base}/videos/${V._id}/stream`); buf = Buffer.from(await s.arrayBuffer());
ok(s.status === 200 && buf.equals(bytes), "after a server restart the uploaded video still streams (stored on disk + MongoDB)");
ok((await L()).j.some((v) => v._id === V._id), "after restart the video is still listed");
ok((await call("GET", `/comments?video=${V._id}`, { token: T1 })).j.count >= 2, "after restart comments are still there");
r = await call("POST", "/auth/login", { body: { email: "asha@example.com", password: "password123" } });
ok(r.status === 200 && !!r.j.token, "after restart users can still sign in");

const vDoc = await M.Video.findById(V._id);
ok((await call("DELETE", `/videos/${V._id}`, { token: T1 })).j.ok && ![vDoc.file, vDoc.thumb, ...(vDoc.renditions || []).map((x) => x.file)].filter(Boolean).some((f) => fs.existsSync(path.join(UPLOADS, f))), "owner deletes a video (original, thumbnail and every quality file are removed)");
ok((await fetch(`${S.base}/videos/${V._id}/stream`)).status === 404, "deleted video no longer streams");
ok((await call("GET", `/comments?video=${V._id}`)).j.count === 0, "comments of a deleted video are removed");
ok((await call("DELETE", `/videos/${P._id}`, { token: TA })).j.ok, "admin can delete any video");
// admin suspends user
r = await call("POST", `/admin/users/${u2.user.id}/disable`, { token: TA });
ok(r.j.disabled === true, "admin suspends a user");
ok((await call("GET", "/auth/me", { token: T2 })).status === 401, "suspended user's session stops working immediately");
ok((await call("POST", "/auth/login", { body: { email: "bala@example.com", password: "password123" } })).status === 403, "suspended user cannot sign in");
await S.stop();

// ======================= 6. E-MAIL CONFIGURATION FAILURES =======================
console.log("\n== E-mail configuration: no fake delivery ==");
const regBody = (e) => ({ name: "Mail Tester", email: e, password: "password123" });
let X = await start({ SMTP_USER: "", SMTP_PASS: "" }, DB + "_nomail");
r = await call("POST", "/auth/register", { srv: X, body: regBody("m1@example.com") });
ok(r.status === 503 && /SMTP_USER/.test(r.j.message) && !r.j.otpToken, "no SMTP settings: sign-up FAILS and names the missing variables (dev)", r.j);
ok(/NOT configured/.test(X.logs()) && !/\b\d{6}\b/.test(X.logs().replace(/\d{6,}/g, (m) => (m.length === 6 ? m : "")).split("API running")[1] || ""), "server log explains what is missing and prints no OTP");
await X.stop();
X = await start({ SMTP_USER: "", SMTP_PASS: "", NODE_ENV: "production", MAIL_MODE: "console" }, DB + "_prod");
r = await call("POST", "/auth/register", { srv: X, body: regBody("m2@example.com") });
ok(r.status === 503 && !/SMTP|console/i.test(r.j.message), "production ignores MAIL_MODE=console and shows users a generic message", r.j);
ok(!/DEV MAIL/.test(X.logs()), "production never prints e-mails or OTPs");
await X.stop();
X = await start({ SMTP_PASS: "wrong-password" }, DB + "_badpass");
r = await call("POST", "/auth/register", { srv: X, body: regBody("m3@example.com") });
ok(r.status === 503 && /login was rejected|Invalid login|SMTP_PASS/i.test(r.j.message) && !r.j.otpToken, "wrong SMTP password: sign-up fails with a clear reason", r.j);
await X.stop();
X = await start({ SMTP_PORT: String(await freePort()) }, DB + "_noport");
r = await call("POST", "/auth/register", { srv: X, body: regBody("m4@example.com") });
ok(r.status === 503 && /Cannot reach the SMTP server/.test(r.j.message), "unreachable SMTP server: clear error", r.j);
await X.stop();
X = await start({ MAIL_MODE: "console", SMTP_USER: "", SMTP_PASS: "" }, DB + "_dev");
r = await call("POST", "/auth/register", { srv: X, body: regBody("m5@example.com") });
ok(r.status === 200 && r.j.otpRequired && /DEV MAIL/.test(X.logs()), "MAIL_MODE=console (explicit, development only) prints the e-mail in the terminal");
await X.stop();
X = await start({ NODE_ENV: "production", JWT_SECRET: "short" }, DB + "_weak");
ok(X.proc.exitCode === 1 || (await sleep(500), X.proc.exitCode === 1), "production refuses to start with a weak JWT_SECRET", X.logs());

// cleanup
await mongoose.connection.dropDatabase();
for (const s of ["_nomail", "_prod", "_badpass", "_noport", "_dev", "_weak"]) { try { await mongoose.connection.getClient().db(DB + s).dropDatabase(); } catch {} }
await mongoose.disconnect();
fs.rmSync(UPLOADS, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
