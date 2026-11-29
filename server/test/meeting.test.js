// Integration test for the meeting signaling server (no database needed)
import http from "http";
import { Server } from "socket.io";
import { io as connect } from "socket.io-client";
import { attachMeetings, hashPass, rooms } from "../meeting.js";

const users = { ta: { _id: "u1", name: "Asha" }, tb: { _id: "u2", name: "Bala" }, tc: { _id: "u3", name: "Chitra" }, td: { _id: "u4", name: "Dev" } };
const records = {
  "abc-defg-hij": { hostId: "u1" },
  "pwd-test-abc": { hostId: "u1", passcodeHash: hashPass("1234") },
  "big-room-abc": { hostId: "u1" },
};
const store = { get: async (id) => records[id], end: async (id) => { records[id].ended = true; }, log: () => {} };
const httpServer = http.createServer();
const server = new Server(httpServer, { maxHttpBufferSize: 8e6 });
attachMeetings(server, store, async (t) => users[t] || null, { max: 3, graceMs: 400 });
await new Promise((r) => httpServer.listen(0, r));
const url = `http://localhost:${httpServer.address().port}`;

let pass = 0, fail = 0;
const ok = (c, name) => { c ? pass++ : fail++; console.log(c ? "PASS" : "FAIL", name); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const client = (token) => new Promise((res, rej) => { const s = connect(url, { auth: { token }, transports: ["websocket"], reconnection: false }); s.on("connect", () => res(s)); s.on("connect_error", rej); });
const join = (s, roomId = "abc-defg-hij", extra = {}) => new Promise((r) => s.emit("join", { roomId, mic: true, cam: true, ...extra }, r));
const once = (s, ev, ms = 1500) => new Promise((r) => { const t = setTimeout(() => r(null), ms); s.once(ev, (d) => { clearTimeout(t); r(d ?? true); }); });

try { await client("nobody"); ok(false, "bad token rejected"); } catch { ok(true, "bad token rejected (secure authentication)"); }

const A = await client("ta"), B = await client("tb"), C = await client("tc"), D = await client("td");
const a = await join(A);
ok(a.ok && a.you.role === "host" && a.peers.length === 0, "owner joins and becomes host");
const pj = once(A, "peer:joined");
const b = await join(B);
ok(b.ok && b.you.role === "guest" && b.peers.length === 1 && b.peers[0].pid === "u1", "guest joins and sees the host");
ok((await pj)?.peer?.pid === "u2", "host is told a guest joined");

const sig = once(A, "signal");
B.emit("signal", { to: "u1", data: { sdp: { type: "offer", sdp: "x" } } });
const sg = await sig;
ok(sg?.from === "u2" && sg.data.sdp.type === "offer", "WebRTC signal is relayed to the right person");

const st = once(A, "peer:state");
B.emit("state", { mic: false, cam: true, sharing: false });
const sd = await st;
ok(sd?.pid === "u2" && sd.mic === false, "mic status is broadcast");

const hd = once(A, "peer:hand");
B.emit("hand", { up: true });
ok((await hd)?.up === true, "raise hand is broadcast");

const cm = once(A, "chat:msg");
B.emit("chat:msg", { text: "hello all" });
ok((await cm)?.text === "hello all", "chat message is delivered");
const c = await join(C);
ok(c.ok && c.chat.length === 1, "late joiner receives chat history");

const dfull = await join(D);
ok(dfull.error === "full", "maximum participants is enforced");
C.emit("leave"); await wait(100);
A.emit("mod:lock", { locked: true }); await wait(100);
const dl = await join(D);
ok(dl.error === "locked", "locked meeting blocks new people");
A.emit("mod:lock", { locked: false }); await wait(100);

const bigFile = once(B, "chat:file", 300);
const fr = await new Promise((r) => A.emit("chat:file", { name: "a.exe", type: "x", data: Buffer.from("abc") }, r));
ok(fr.error === "type", "dangerous file types are blocked");
const fr2 = await new Promise((r) => A.emit("chat:file", { name: "big.pdf", type: "application/pdf", data: Buffer.alloc(6 * 1024 * 1024) }, r));
ok(fr2.error === "size", "files over 5 MB are blocked");
const fr3 = once(B, "chat:file");
const fr4 = await new Promise((r) => A.emit("chat:file", { name: "note.txt", type: "text/plain", data: Buffer.from("hi there") }, r));
ok(fr4.ok && (await fr3)?.file?.name === "note.txt", "small file is shared");
await bigFile;

const gm = once(B, "mod:mute");
A.emit("mod:mute", { pid: "u2" });
ok(!!(await gm), "host can mute a participant");
const noMute = once(A, "mod:mute", 300);
B.emit("mod:mute", { pid: "u1" });
ok((await noMute) === null, "a guest cannot mute the host");

A.emit("mod:perm", { pid: "u2", chat: false });
await wait(100);
const cr = await new Promise((r) => B.emit("chat:msg", { text: "hi" }, r));
ok(cr.error === "chat_disabled", "host can turn chat off for one person");
const den = once(B, "denied");
A.emit("mod:perm", { pid: "u2", share: false });
await wait(100);
B.emit("state", { mic: true, cam: true, sharing: true });
ok((await den)?.what === "share", "screen sharing permission is enforced by the server");
A.emit("mod:perm", { pid: null, share: true, chat: true });
await wait(100);

A.emit("mod:cohost", { pid: "u2", on: true });
await wait(100);
ok(rooms.get("abc-defg-hij").people.get("u2").role === "cohost", "host can assign a co-host");

// reconnection after a network drop
const rc = once(A, "peer:reconnecting");
B.disconnect();
ok((await rc)?.pid === "u2", "others are told when someone drops");
const B2 = await client("tb");
const pj2 = once(A, "peer:joined");
const rb = await join(B2);
ok(rb.ok && rb.rejoin && rb.you.role === "cohost", "reconnecting inside the grace time keeps the same seat and role");
ok((await pj2)?.rejoin === true, "others are told it was a rejoin so they rebuild the connection");

// same account on a second tab or device
const B3 = await client("tb");
const rep = once(B2, "replaced");
await join(B3);
ok(!!(await rep), "opening the meeting on a second device replaces the first");

// timeout removal
const left = once(A, "peer:left", 2000);
B3.disconnect();
ok((await left)?.why === "timeout", "someone who does not return is removed after the grace time");
const B4 = await client("tb"); await join(B4);

// remove and ban
const rem = once(B4, "removed");
A.emit("mod:remove", { pid: "u2" });
ok(!!(await rem), "host can remove a participant");
const B5 = await client("tb");
ok((await join(B5)).error === "removed", "a removed person cannot rejoin");

// passcode
const pw = await join(await client("tc"), "pwd-test-abc");
ok(pw.error === "passcode", "wrong passcode is rejected");
const pw2 = await join(await client("tc"), "pwd-test-abc", { passcode: "1234" });
ok(pw2.ok, "correct passcode is accepted");
ok((await join(await client("td"), "no-suc-hroom")).error === "not_found", "unknown meeting is rejected");

// host leaves, host role moves on
const C2 = await client("tc"); await join(C2);
const ru = once(C2, "room:update");
A.emit("leave");
const upd = await ru;
ok(upd?.hostId && upd.hostId !== "u1", "host role passes on when the host leaves");

// end for everyone
const A2 = await client("ta"); const ja = await join(A2);
ok(ja.you.role === "host", "owner gets the host role back when returning");
const en = once(C2, "meeting:ended");
A2.emit("mod:end");
ok(!!(await en), "host can end the meeting for everyone");
ok((await join(await client("tb"))).error === "not_found", "an ended meeting cannot be joined");

console.log(`\n${pass} passed, ${fail} failed`);
server.close(); httpServer.close();
process.exit(fail ? 1 : 0);
