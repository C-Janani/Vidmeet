export const fmt = (s) => {
  s = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${x}` : `${m}:${x}`;
};
export const ago = (d) => {
  const s = (Date.now() - new Date(d)) / 1000;
  for (const [n, u] of [[31536000, "year"], [2592000, "month"], [86400, "day"], [3600, "hour"], [60, "minute"]])
    if (s >= n) { const k = Math.floor(s / n); return `${k} ${u}${k > 1 ? "s" : ""} ago`; }
  return "just now";
};
export const grad = (id = "") => {
  let n = 0;
  for (const c of id) n = (n * 31 + c.charCodeAt(0)) % 360;
  return `linear-gradient(135deg,hsl(${n} 60% 38%),hsl(${(n + 70) % 360} 70% 18%))`;
};
export const views = (n = 0) => (n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? (n / 1e3).toFixed(1) + "K" : n) + " views";
export const bytes = (n = 0) => (n >= 1e9 ? (n / 1e9).toFixed(2) + " GB" : n >= 1e6 ? (n / 1e6).toFixed(1) + " MB" : n >= 1e3 ? Math.round(n / 1e3) + " KB" : n + " B");

// WebVTT text -> [{start, end, text}] (seconds). Used for the subtitle overlay (text is shown as plain text, never as HTML).
export function parseVtt(vtt) {
  const sec = (x) => { const m = /(?:(\d+):)?(\d+):(\d+)[.,](\d+)/.exec(x); return m ? (+m[1] || 0) * 3600 + +m[2] * 60 + +m[3] + +`0.${m[4]}` : NaN; };
  const out = [];
  for (const b of String(vtt || "").replace(/\r\n?/g, "\n").split(/\n{2,}/)) {
    const lines = b.split("\n"), i = lines.findIndex((l) => l.includes("-->"));
    if (i < 0) continue;
    const [a, z] = lines[i].split("-->"), start = sec(a), end = sec(z), text = lines.slice(i + 1).join("\n").replace(/<[^>]*>/g, "").trim();
    if (text && Number.isFinite(start) && Number.isFinite(end)) out.push({ start, end, text });
  }
  return out.sort((a, b) => a.start - b.start);
}
// The subtitle line that is visible at time t (binary search)
export function cueAt(cues, t) {
  let lo = 0, hi = cues.length - 1, best = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (cues[m].start <= t) { best = m; lo = m + 1; } else hi = m - 1; }
  for (let i = best; i >= 0 && i > best - 3; i--) if (t < cues[i].end && t >= cues[i].start) return cues[i].text;   // look back a little for overlapping lines
  return "";
}
