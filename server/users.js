import { User } from "./models.js";

// Every user gets a unique @username (used for mentions)
export async function ensureUsername(u) {
  if (u.username) return u.username;
  const base = ((u.name || u.email.split("@")[0]).toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 16)) || "user";
  for (let i = 0; i < 10; i++) {
    const cand = i ? base + Math.floor(1000 + Math.random() * 9000) : base;
    if (await User.exists({ username: cand })) continue;
    try { await User.updateOne({ _id: u._id, username: { $exists: false } }, { username: cand }); u.username = cand; return cand; } catch {}
  }
  return null;
}
