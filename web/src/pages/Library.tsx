import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, dosage, type VideoItem } from "../api";
import { AddVideo } from "../components/AddVideo";

export function Library() {
  const [items, setItems] = useState<VideoItem[] | null>(null);
  const [q, setQ] = useState("");
  const nav = useNavigate();
  useEffect(() => { api<VideoItem[]>("/api/library").then(setItems); }, []);
  const list = (items ?? []).filter((i) => (i.name || "Untitled").toLowerCase().includes(q.toLowerCase()));

  return (
    <>
      <h1>Exercise library</h1>
      <p className="muted small">Film yourself demonstrating an exercise once, then add it to any client's session and adjust the numbers.</p>
      <div className="card add-card">
        <AddVideo
          filmLabel="Film library exercise"
          create={async (contentType) => {
            const r = await api<{ item: VideoItem; uploadUrl: string }>("/api/library", { body: { contentType } });
            return { id: r.item.id, uploadUrl: r.uploadUrl };
          }}
          process={async (id) => { await api(`/api/library/${id}/process`, { method: "POST" }); nav(`/library/${id}`); }}
          extra={<button className="btn" onClick={async () => {
            const r = await api<{ item: VideoItem }>("/api/library", { body: { name: "" } });
            nav(`/library/${r.item.id}`);
          }}>Add without video</button>}
        />
      </div>
      <input className="search" placeholder="Search library" value={q} onChange={(e) => setQ(e.target.value)} />
      {items === null ? <p className="muted">Loading…</p> : list.length === 0 ? <p className="muted">No library exercises yet.</p> : (
        <ul className="list">
          {list.map((i) => (
            <li key={i.id}>
              <Link to={`/library/${i.id}`} className="list-main">
                <strong>{i.name || "Untitled"}</strong>
                <span className="muted small">
                  {i.processing !== "ready" ? "Processing…" : dosage(i) || "No default dosage"}{!i.videoKey && " · no video"}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
