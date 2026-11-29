import jwt from "jsonwebtoken";
import { Session, User } from "./models.js";

export const sign = (u, sid) => jwt.sign({ id: u._id, sid }, process.env.JWT_SECRET, { expiresIn: "7d" });

// Checks the JWT and that its session has not been revoked (logout / "log out other sessions")
export const auth = async (req, res, next) => {
  try {
    const token = (req.headers.authorization || "").replace("Bearer ", "");
    const { id, sid } = jwt.verify(token, process.env.JWT_SECRET);
    const s = sid && (await Session.findOneAndUpdate({ _id: sid, user: id, revoked: false }, { lastSeen: new Date() }));
    if (!s) throw new Error("revoked");
    req.uid = id; req.sid = sid;
    next();
  } catch {
    res.status(401).json({ message: "Your session has ended. Please sign in again." });
  }
};

// Wraps async route handlers so errors reach the error middleware
export const h = (fn) => (req, res, next) => fn(req, res, next).catch(next);

// Used by the meeting sockets: returns the user for a valid, non-revoked session token
export async function userFromToken(token) {
  try {
    const { id, sid } = jwt.verify(token, process.env.JWT_SECRET);
    if (!sid || !(await Session.exists({ _id: sid, user: id, revoked: false }))) return null;
    return await User.findById(id).select("name email");
  } catch { return null; }
}

// Admin gate for every /api/admin route. The role is read from the database on every request,
// never from the token or the request body, so a user cannot make themselves admin.
export const requireAdmin = async (req, res, next) => {
  try {
    const u = await User.findById(req.uid).select("role disabled emailVerified");
    if (!u || u.role !== "admin" || u.disabled || !u.emailVerified) return res.status(403).json({ message: "Administrators only." });
    req.isAdmin = true;
    next();
  } catch (e) { next(e); }
};
