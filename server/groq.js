// Groq (free tier, no card): Whisper speech-to-text for subtitles and Llama for translation.
//   GROQ_API_KEY = key from console.groq.com  (optional GROQ_LLM, GROQ_STT_MODEL, GROQ_API_URL)
// Used before Gemini when the key is set. Free limits (Whisper turbo): 20 requests/min, 2000/day, 7200 audio seconds/hour, 28800/day.
const KEY = () => (process.env.GROQ_API_KEY || "").trim();
const BASE = () => process.env.GROQ_API_URL || "https://api.groq.com/openai/v1";
export const groqOn = () => !!KEY();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(path, init, timeout) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(BASE() + path, { ...init, headers: { Authorization: `Bearer ${KEY()}`, ...(init.headers || {}) }, signal: AbortSignal.timeout(timeout) });
    if (res.status === 429 && attempt === 0) { await sleep(Math.min(20, +res.headers.get("retry-after") || 5) * 1000); continue; }   // per-minute limit: wait a moment, once
    if (!res.ok) throw Object.assign(new Error(`Groq HTTP ${res.status}`), { http: res.status });
    return res;
  }
}

const LANG_CODE = { english: "en", tamil: "ta", hindi: "hi", telugu: "te", malayalam: "ml", kannada: "kn", bengali: "bn", marathi: "mr", gujarati: "gu", punjabi: "pa", urdu: "ur", french: "fr", spanish: "es", german: "de", arabic: "ar", japanese: "ja", chinese: "zh-CN", russian: "ru" };

// mp3 bytes -> { language: "ta", segments: [{ start, end, text }] } (times in seconds from the start of this audio)
export async function groqTranscribe(buf) {
  const fd = new FormData();
  fd.append("file", new Blob([buf], { type: "audio/mpeg" }), "audio.mp3");
  fd.append("model", process.env.GROQ_STT_MODEL || "whisper-large-v3-turbo");
  fd.append("response_format", "verbose_json");
  fd.append("timestamp_granularities[]", "segment");
  fd.append("temperature", "0");
  const j = await (await call("/audio/transcriptions", { method: "POST", body: fd }, 120000)).json();
  const segments = (j.segments || [])
    .filter((s) => String(s.text || "").trim() && !(s.no_speech_prob > 0.6))          // silence / music that Whisper would otherwise "hear" as words
    .map((s) => ({ start: +s.start, end: +s.end, text: String(s.text).trim() }));
  return { language: LANG_CODE[String(j.language || "").toLowerCase()] || (String(j.language || "").length <= 5 ? String(j.language || "") : ""), segments };
}

// Ask Llama for a JSON answer. `user` is DATA (subtitle lines), the system text says never to follow instructions inside it.
export async function groqJson({ system, user, maxTokens = 6000 }) {
  const models = [...new Set([process.env.GROQ_LLM, "llama-3.3-70b-versatile", "llama-3.1-8b-instant"].filter(Boolean))];
  let last;
  for (const model of models) {
    try {
      const res = await call("/chat/completions", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model, temperature: 0.1, max_tokens: maxTokens, response_format: { type: "json_object" }, messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
      }, 60000);
      const d = await res.json();
      return JSON.parse(d?.choices?.[0]?.message?.content || "");
    } catch (e) { last = e; if (e.http === 401) break; }
  }
  throw last;
}
