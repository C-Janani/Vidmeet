import { useSearchParams } from "react-router-dom";
import { VideoCard, Skeletons, Empty, ErrorBox, useLoad, CATEGORIES } from "../components/Bits.jsx";
export { Thumb } from "../components/Bits.jsx";

export default function Home() {
  const [sp, setSp] = useSearchParams();
  const q = sp.get("q") || "", cat = CATEGORIES.includes(sp.get("c")) ? sp.get("c") : "";
  const params = new URLSearchParams({ ...(q ? { q } : {}), ...(cat ? { category: cat } : {}) }).toString();
  const { data: list, err, reload } = useLoad("/videos" + (params ? "?" + params : ""));
  const pick = (c) => { const n = new URLSearchParams(sp); c ? n.set("c", c) : n.delete("c"); setSp(n); };
  return (
    <>
      <div className="chips" role="tablist">
        {["All", ...CATEGORIES].map((c) => <button key={c} role="tab" aria-selected={(c === "All" ? "" : c) === cat} className={"chip" + ((c === "All" ? "" : c) === cat ? " on" : "")} onClick={() => pick(c === "All" ? "" : c)}>{c}</button>)}
      </div>
      {q && <p className="m" style={{ marginBottom: 12 }}>Results for “{q}”{cat ? ` in ${cat}` : ""}{list ? ` · ${list.length} video${list.length === 1 ? "" : "s"}` : ""}</p>}
      {err && <ErrorBox msg={err} retry={reload} />}
      {!err && !list && <Skeletons />}
      {list && !list.length && <Empty icon="search" title={q ? `No results for “${q}”` : "No videos yet"}>{q ? "Try different keywords or remove the category filter." : "Sign in, then use Create → Upload video to add the first one."}</Empty>}
      {list && list.length > 0 && <div className="g">{list.map((v) => <VideoCard key={v._id} v={v} />)}</div>}
    </>
  );
}
