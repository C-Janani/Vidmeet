// Comment safety rules: profanity, spam, repeated symbols, malicious links
const ALLOWED = (process.env.ALLOWED_LINK_DOMAINS || "youtube.com,youtu.be,wikipedia.org,github.com").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
const collapse = (w) => w.replace(/(.)\1+/g, "$1");
const BAD_RAW = ("fuck,fucker,fucked,fucks,fucking,motherfucker,shit,shitty,bitch,bitches,bastard,bastards,asshole,assholes,dick,dickhead,cunt,slut,whore,retard,nigger,nigga,faggot,pussy," +
  "madarchod,bhenchod,behenchod,chutiya,gandu,gaandu,randi,harami,punda,pundai,thevidiya,thevudiya,koothi,oombu," + (process.env.BAD_WORDS || ""))
  .split(",").map((w) => w.trim().toLowerCase()).filter(Boolean);
const BAD = BAD_RAW.map(collapse);
const BAD_RE = new RegExp(`(^|[^a-z])(${BAD.join("|")})([^a-z]|$)`);
const SPAM_PHRASES = /(free money|click here|subscribe to my channel|check my profile|earn \$?\d+ (a|per) day|whatsapp me|dm me for|buy followers|promo code)/i;

// Lowercase, remove accents, undo common letter swaps (sh1t, @ss). "star" keeps * and # as wildcards (f*ck).
const base = (s, star) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/@\w+/g, " ").replace(/[$5]/g, "s").replace(/[@4]/g, "a").replace(/0/g, "o").replace(/[1!|]/g, "i").replace(/3/g, "e").replace(/7/g, "t")
  .replace(/[*#]/g, star ? "?" : "").replace(/[.\-_]/g, "");

function abusive(text) {
  if (BAD_RE.test(" " + collapse(base(text, false)) + " ")) return true;
  const w = base(text, true);
  if (!w.includes("?")) return false;
  return w.split(/[^a-z?]+/).some((tok) => {
    if (!tok.includes("?") || tok.length < 3) return false;
    const re = new RegExp("^" + tok.replace(/\?/g, "[a-z]") + "$");
    return BAD_RAW.some((b) => re.test(b));
  });
}

const URL_RE = /((?:https?:\/\/|ftp:\/\/|www\.)[^\s]+)|(\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|in|io|co|me|ly|gl|xyz|top|tk|ru|cn|click|zip|link|info|biz|site|online|app|dev|shop|cc|ws)\b[^\s]*)/gi;

function badLink(text) {
  if (/(javascript|data|vbscript):/i.test(text)) return true;
  for (const m of text.match(URL_RE) || []) {
    let host;
    try { host = new URL(/^[a-z]+:\/\//i.test(m) ? m : "http://" + m).hostname.toLowerCase().replace(/^www\./, ""); } catch { return true; }
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes("xn--")) return true;
    if (!ALLOWED.some((d) => host === d || host.endsWith("." + d))) return true;
  }
  return false;
}

// Returns null when the text is fine, or { code, message }
export function checkText(text) {
  if (abusive(text)) return { code: "abusive", message: "Your comment contains abusive language. Please rewrite it politely." };
  if (badLink(text)) return { code: "link", message: "Links to unknown or unsafe websites are not allowed." };
  const parts = [...new Intl.Segmenter().segment(text)].map((s) => s.segment);
  const symbols = parts.filter((g) => !/[\p{L}\p{N}\s]/u.test(g));
  if (symbols.length >= 6 && new Set(symbols).size <= 2 && symbols.length / parts.length > 0.5) return { code: "symbols", message: "Your comment is mostly repeated symbols or emojis." };
  if (/(.)\1{9,}/u.test(text) || /\b(\S+)(\s+\1\b){4,}/iu.test(text)) return { code: "spam", message: "Your comment looks like spam (too much repetition)." };
  if (SPAM_PHRASES.test(text) || (text.match(/@\w+/g) || []).length > 5) return { code: "spam", message: "Your comment looks like spam." };
  return null;
}

// Normalised text for duplicate detection
export const normText = (t) => t.toLowerCase().replace(/@\w+/g, "").replace(/\s+/g, " ").trim();
export const mentionNames = (t) => [...new Set((t.match(/@([a-z0-9_]{2,20})/gi) || []).map((m) => m.slice(1).toLowerCase()))].slice(0, 10);

// Which writing system is the comment in (shown as a label, works for mixed text)
const SCRIPTS = [["Tamil", /[\u0B80-\u0BFF]/g], ["Hindi/Marathi", /[\u0900-\u097F]/g], ["Telugu", /[\u0C00-\u0C7F]/g], ["Malayalam", /[\u0D00-\u0D7F]/g], ["Kannada", /[\u0C80-\u0CFF]/g],
  ["Bengali", /[\u0980-\u09FF]/g], ["Gujarati", /[\u0A80-\u0AFF]/g], ["Punjabi", /[\u0A00-\u0A7F]/g], ["Arabic/Urdu", /[\u0600-\u06FF]/g], ["Chinese/Japanese", /[\u3040-\u30FF\u4E00-\u9FFF]/g], ["Russian", /[\u0400-\u04FF]/g], ["Latin", /[A-Za-z\u00C0-\u024F]/g]];
export function scriptOf(t) {
  const c = SCRIPTS.map(([n, re]) => [n, (t.match(re) || []).length]).filter(([, k]) => k).sort((a, b) => b[1] - a[1]);
  if (!c.length) return "Other";
  return c.length > 1 && c[1][1] >= c[0][1] * 0.3 ? "Mixed" : c[0][0];
}
