const B = import.meta.env.VITE_API_URL || "/api";
export const url = (p) => B + p;
const token = () => localStorage.getItem("token");
// Identifies this browser so the server can recognise trusted devices
export const deviceId = () => {
  let d = localStorage.getItem("deviceId");
  if (!d) { d = crypto.randomUUID(); localStorage.setItem("deviceId", d); }
  return d;
};
const headers = () => ({ "x-device-id": deviceId(), ...(token() ? { Authorization: "Bearer " + token() } : {}) });
const expired = (status) => { if (status === 401 && token()) { localStorage.removeItem("token"); window.dispatchEvent(new Event("auth-expired")); } };

export async function api(path, { method = "GET", body } = {}) {
  let r;
  const slow = setTimeout(() => window.dispatchEvent(new Event("slow-api")), 5000);   // free servers sleep; tell the user instead of looking stuck
  try {
    r = await fetch(B + path, {
      method,
      headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...headers() },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    clearTimeout(slow);
    throw new Error("Network error. Check your connection and try again.");
  }
  clearTimeout(slow);
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { expired(r.status); throw Object.assign(new Error(d.message || "Something went wrong"), { code: d.code, status: r.status }); }
  return d;
}

// Multipart upload with progress (fetch cannot report upload progress)
export function upload(path, form, onProgress, onXhr) {
  return new Promise((ok, no) => {
    const x = new XMLHttpRequest();
    x.open("POST", B + path);
    onXhr?.(x);
    Object.entries(headers()).forEach(([k, v]) => x.setRequestHeader(k, v));
    x.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    x.onload = () => {
      let d = {};
      try { d = JSON.parse(x.responseText); } catch {}
      if (x.status === 401) expired(401);
      x.status < 300 ? ok(d) : no(new Error(d.message || (x.status === 413 ? "File is too large" : "Upload failed")));
    };
    x.onerror = () => no(new Error("Network error. Check your connection and try again."));
    x.onabort = () => no(new Error("Upload cancelled"));
    x.send(form);
  });
}
