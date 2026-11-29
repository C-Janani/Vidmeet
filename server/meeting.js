// Real-time meeting signaling (Socket.io). Media never passes through this server:
// browsers connect directly (WebRTC, encrypted with DTLS-SRTP) and only exchange connection details here.
import crypto from "crypto";

export const rooms = new Map();
export const hashPass = (p) => crypto.createHash("sha256").update("meet:" + String(p || "")).digest("hex");
const BLOCKED_FILE = /\.(exe|bat|cmd|com|scr|msi|js|jse|vbs|ps1|sh|jar|dll|apk|app|dmg|iso)$/i;
const MAX_FILE = 5 * 1024 * 1024;

const pub = (p) => ({ pid: p.userId, name: p.name, role: p.role, mic: p.mic, cam: p.cam, sharing: p.sharing, hand: p.hand, perms: p.perms, connected: p.connected });
const isMod = (p) => !!p && (p.role === "host" || p.role === "cohost");

export function attachMeetings(io, store, authenticate, opts = {}) {
  const MAX = opts.max ?? (+process.env.MEETING_MAX || 8);   // group size limit (mesh calls work best up to 8)
  const GRACE = opts.graceMs ?? 25000;                         // time to reconnect after a network drop or refresh
  const EMPTY = opts.emptyMs ?? 10 * 60e3;                     // an empty room stays open for 10 minutes

  io.use(async (socket, next) => {
    const u = await authenticate(socket.handshake.auth?.token);
    if (!u) return next(new Error("auth"));
    socket.data.userId = String(u._id); socket.data.name = u.name;
    next();
  });

  async function getRoom(id) {
    if (rooms.has(id)) return rooms.get(id);
    const rec = await store.get(id);
    if (!rec || rec.ended) return null;
    const room = { id, ownerId: String(rec.hostId), hostId: String(rec.hostId), passcodeHash: rec.passcodeHash || "", locked: false,
      defaults: { share: true, chat: true }, people: new Map(), banned: new Set(), chat: [], startedAt: Date.now(), recording: false };
    rooms.set(id, room);
    return room;
  }
  const settings = (r) => ({ locked: r.locked, defaults: r.defaults, recording: r.recording });
  const snapshot = (r) => ({ peers: [...r.people.values()].map(pub), settings: settings(r), hostId: r.hostId });

  function pickHost(r) {
    const list = [...r.people.values()].sort((a, b) => a.joinedAt - b.joinedAt);
    const next = r.people.get(r.ownerId) || list.find((p) => p.role === "cohost") || list.find((p) => p.connected) || list[0];
    if (!next) return;
    r.people.forEach((p) => { if (p.role === "host") p.role = "guest"; });
    next.role = "host"; r.hostId = next.userId;
  }

  function removePerson(r, uid, why) {
    const p = r.people.get(uid);
    if (!p) return;
    clearTimeout(p.timer);
    r.people.delete(uid);
    io.to(r.id).emit("peer:left", { pid: uid, why });
    if (r.hostId === uid) pickHost(r);
    io.to(r.id).emit("room:update", snapshot(r));
    if (!r.people.size) {
      clearTimeout(r.emptyTimer);
      r.emptyTimer = setTimeout(() => { if (!r.people.size) rooms.delete(r.id); }, EMPTY);
    }
  }

  io.on("connection", (socket) => {
    const uid = socket.data.userId;
    let room = null;
    const me = () => room?.people.get(uid);
    const live = () => { const p = me(); return !!p && p.sid === socket.id; };

    socket.on("join", async (data, ack) => {
      const done = typeof ack === "function" ? ack : () => {};
      try {
        const r = await getRoom(String(data?.roomId || "").toLowerCase());
        if (!r) return done({ error: "not_found", message: "This meeting was not found or has already ended." });
        if (r.banned.has(uid)) return done({ error: "removed", message: "The host removed you from this meeting." });
        let p = r.people.get(uid);
        const rejoin = !!p;
        if (rejoin) {                       // refresh, reconnect, or another tab/device
          clearTimeout(p.timer);
          if (p.sid && p.sid !== socket.id) { const old = io.sockets.sockets.get(p.sid); if (old) { old.emit("replaced"); old.leave(r.id); } }
        } else {
          if (r.passcodeHash && uid !== r.ownerId && hashPass(data?.passcode) !== r.passcodeHash) return done({ error: "passcode", message: "Wrong meeting passcode." });
          if (r.locked && uid !== r.ownerId) return done({ error: "locked", message: "The host has locked this meeting." });
          if (r.people.size >= MAX) return done({ error: "full", message: `This meeting is full (maximum ${MAX} people).` });
          p = { userId: uid, name: socket.data.name, role: "guest", mic: !!data?.mic, cam: !!data?.cam, sharing: false, hand: false, perms: { ...r.defaults }, joinedAt: Date.now() };
          r.people.set(uid, p);
          clearTimeout(r.emptyTimer);
          store.log?.(r.id, uid, p.name);
        }
        room = r; p.sid = socket.id; p.connected = true;
        if (rejoin) { p.mic = data?.mic ?? p.mic; p.cam = data?.cam ?? p.cam; }
        // The owner always holds the host role when present. If nobody is host, the person joining becomes host.
        const hostHere = [...r.people.values()].some((x) => x.role === "host" && x.userId !== uid);
        if (uid === r.ownerId || (!hostHere && p.role !== "host")) {
          r.people.forEach((x) => { if (x.role === "host" && x.userId !== uid) x.role = "cohost"; });
          p.role = "host"; r.hostId = uid;
        }
        socket.to(r.id).emit("peer:joined", { peer: pub(p), rejoin });
        socket.join(r.id);
        io.to(r.id).emit("room:update", snapshot(r));
        done({ ok: true, you: pub(p), ...snapshot(r), peers: [...r.people.values()].filter((x) => x.userId !== uid).map(pub), chat: r.chat.slice(-100), startedAt: r.startedAt, serverTime: Date.now(), rejoin });
      } catch (e) { console.error("join failed", e); done({ error: "server", message: "Could not join the meeting. Please try again." }); }
    });

    socket.on("signal", ({ to, data } = {}) => {
      if (!live()) return;
      const t = room.people.get(String(to));
      if (t?.sid) io.to(t.sid).emit("signal", { from: uid, data });
    });

    socket.on("state", (s = {}) => {
      if (!live()) return;
      const p = me();
      if (s.sharing && !p.perms.share && !isMod(p)) { socket.emit("denied", { what: "share" }); s.sharing = false; }
      p.mic = !!s.mic; p.cam = !!s.cam; p.sharing = !!s.sharing;
      io.to(room.id).emit("peer:state", { pid: uid, mic: p.mic, cam: p.cam, sharing: p.sharing });
    });

    socket.on("hand", ({ up } = {}) => { if (!live()) return; me().hand = !!up; io.to(room.id).emit("peer:hand", { pid: uid, up: !!up }); });

    socket.on("chat:msg", (d = {}, ack) => {
      const done = typeof ack === "function" ? ack : () => {};
      if (!live()) return;
      const p = me(), text = String(d.text || "").trim().slice(0, 1000);
      if (!p.perms.chat && !isMod(p)) return done({ error: "chat_disabled", message: "The host turned chat off for you." });
      if (!text) return;
      p.chatTimes = (p.chatTimes || []).filter((t) => Date.now() - t < 10000);
      if (p.chatTimes.length >= 8) return done({ error: "slow", message: "You are sending messages too fast." });
      p.chatTimes.push(Date.now());
      const m = { id: crypto.randomUUID(), from: uid, name: p.name, text, ts: Date.now() };
      room.chat.push(m); if (room.chat.length > 200) room.chat.shift();
      io.to(room.id).emit("chat:msg", m); done({ ok: true });
    });

    socket.on("chat:file", (d = {}, ack) => {
      const done = typeof ack === "function" ? ack : () => {};
      if (!live()) return;
      const p = me(), name = String(d.name || "file").replace(/[^\w.\- ()]/g, "_").slice(0, 100), size = d.data?.byteLength ?? d.data?.length ?? 0;
      if (!p.perms.chat && !isMod(p)) return done({ error: "chat_disabled", message: "The host turned chat off for you." });
      if (BLOCKED_FILE.test(name)) return done({ error: "type", message: "This type of file cannot be shared." });
      if (!size || size > MAX_FILE) return done({ error: "size", message: "Files can be up to 5 MB." });
      io.to(room.id).emit("chat:file", { id: crypto.randomUUID(), from: uid, name: p.name, ts: Date.now(), file: { name, type: String(d.type || "application/octet-stream").slice(0, 100), size, data: d.data } });
      done({ ok: true });
    });

    // ----- moderation: host and co-hosts -----
    const target = (pid) => { const t = room?.people.get(String(pid)); return t && t.userId !== uid ? t : null; };
    const guestOnly = (a, t) => a.role === "host" ? t : (t.role === "guest" ? t : null);
    socket.on("mod:mute", ({ pid } = {}) => {
      if (!live() || !isMod(me())) return;
      const t = target(pid) && guestOnly(me(), target(pid));
      if (!t) return;
      t.mic = false; io.to(t.sid).emit("mod:mute"); io.to(room.id).emit("peer:state", { pid: t.userId, mic: false, cam: t.cam, sharing: t.sharing });
    });
    socket.on("mod:mute-all", () => {
      if (!live() || !isMod(me())) return;
      room.people.forEach((t) => { if (t.userId !== uid && !isMod(t)) { t.mic = false; io.to(t.sid).emit("mod:mute"); io.to(room.id).emit("peer:state", { pid: t.userId, mic: false, cam: t.cam, sharing: t.sharing }); } });
    });
    socket.on("mod:remove", ({ pid } = {}) => {
      if (!live() || !isMod(me())) return;
      const t = target(pid) && guestOnly(me(), target(pid));
      if (!t) return;
      room.banned.add(t.userId);
      const s = io.sockets.sockets.get(t.sid);
      s?.emit("removed"); s?.leave(room.id);
      removePerson(room, t.userId, "removed");
    });
    socket.on("mod:lock", ({ locked } = {}) => { if (!live() || !isMod(me())) return; room.locked = !!locked; io.to(room.id).emit("room:update", snapshot(room)); });
    socket.on("mod:cohost", ({ pid, on } = {}) => {
      if (!live() || me().role !== "host") return;
      const t = target(pid);
      if (!t || t.role === "host") return;
      t.role = on ? "cohost" : "guest"; io.to(room.id).emit("room:update", snapshot(room));
    });
    // pid null = default for everyone who is not a host or co-host
    socket.on("mod:perm", ({ pid, share, chat } = {}) => {
      if (!live() || !isMod(me())) return;
      const apply = (p) => { if (typeof share === "boolean") p.perms.share = share; if (typeof chat === "boolean") p.perms.chat = chat; };
      if (pid == null) { apply({ perms: room.defaults }); room.people.forEach((p) => { if (!isMod(p)) apply(p); }); }
      else { const t = target(pid); if (!t || isMod(t)) return; apply(t); }
      io.to(room.id).emit("room:update", snapshot(room));
    });
    socket.on("mod:lower-hands", () => { if (!live() || !isMod(me())) return; room.people.forEach((p) => { if (p.hand) { p.hand = false; io.to(room.id).emit("peer:hand", { pid: p.userId, up: false }); } }); });
    socket.on("rec", ({ on } = {}) => { if (!live() || me().role !== "host") return; room.recording = !!on; io.to(room.id).emit("room:update", snapshot(room)); io.to(room.id).emit("rec:state", { on: !!on, by: me().name }); });
    socket.on("mod:end", async () => {
      if (!live() || me().role !== "host") return;
      const r = room;
      io.to(r.id).emit("meeting:ended");
      rooms.delete(r.id);
      await store.end?.(r.id);
      io.in(r.id).disconnectSockets(true);
    });

    socket.on("leave", () => { if (!live()) return; const r = room; socket.leave(r.id); removePerson(r, uid, "left"); room = null; });
    socket.on("disconnect", () => {
      if (!live()) return;
      const r = room, p = me();
      p.connected = false;
      io.to(r.id).emit("peer:reconnecting", { pid: uid });
      p.timer = setTimeout(() => { if (!p.connected) removePerson(r, uid, "timeout"); }, GRACE);
    });
  });
  return { rooms };
}
