import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, type Fields, type VideoItem } from "../api";
import { AddVideo } from "../components/AddVideo";
import { ExerciseForm, ProcessingBadge, Transcript } from "../components/ExerciseForm";

export function LibraryItemPage() {
  const { id } = useParams() as { id: string };
  const [item, setItem] = useState<VideoItem | null>(null);
  const nav = useNavigate();
  const base = `/api/library/${id}`;
  const load = useCallback(() => api<VideoItem>(base).then(setItem), [base]);
  useEffect(() => { load(); }, [load]);
  const busy = item && item.processing !== "ready" && item.processing !== "error";
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(load, 2500);
    return () => clearInterval(t);
  }, [busy, load]);

  if (!item) return <p className="muted">Loading…</p>;
  return (
    <>
      <Link to="/library" className="back">‹ Library</Link>
      <h1>{item.name || "New library exercise"}</h1>
      <div className="card exercise">
        {item.videoUrl && <video className="clip" src={item.videoUrl} controls playsInline preload="metadata" />}
        <ProcessingBadge p={item.processing} error={item.processingError} />
        {!busy && (
          <>
            <ExerciseForm value={item} uncertain={item.uncertain}
              onSave={async (p: Partial<Fields>) => setItem(await api<VideoItem>(base, { method: "PATCH", body: p }))} />
            {item.transcript !== undefined && (
              <Transcript text={item.transcript} onRerun={async (t) => setItem(await api<VideoItem>(`${base}/reextract`, { body: { transcript: t } }))} />
            )}
            <p className="hint">These are the default numbers and cues. You can change them for each client.</p>
          </>
        )}
      </div>
      <div className="card">
        <h2>{item.videoKey ? "Replace video" : "Add a video"}</h2>
        <AddVideo
          filmLabel="Film"
          create={async (contentType) => {
            const r = await api<{ item: VideoItem; uploadUrl: string }>(`${base}/video`, { body: { contentType } });
            setItem({ ...r.item, videoUrl: null });
            return { id, uploadUrl: r.uploadUrl };
          }}
          process={async () => { setItem(await api<VideoItem>(`${base}/process`, { method: "POST" })); }}
        />
      </div>
      <button className="btn danger" onClick={async () => {
        if (!confirm("Delete this library exercise and its video? Clients who already have it keep the text, but its video will no longer play for them.")) return;
        await api(base, { method: "DELETE" });
        nav("/library");
      }}>Delete from library</button>
    </>
  );
}
