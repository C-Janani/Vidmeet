// Small in-memory rate limiter for sign-in related endpoints (use Redis if you run several servers).
const hits = new Map();
setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (v.reset < now) hits.delete(k); }, 60e3).unref();

export const limit = ({ name, windowMs, max, by = (req) => req.ip, message = "Too many attempts. Please wait a few minutes and try again." }) => (req, res, next) => {
  const key = `${name}:${by(req)}`, now = Date.now();
  let e = hits.get(key);
  if (!e || e.reset < now) { e = { n: 0, reset: now + windowMs }; hits.set(key, e); }
  if (++e.n > max) {
    res.set("Retry-After", String(Math.ceil((e.reset - now) / 1000)));
    return res.status(429).json({ message, code: "rate_limited" });
  }
  next();
};
