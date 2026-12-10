import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, copyText, dosage, type Client, type Exercise, type Fields, type Session, type VideoItem } from "../api";
import { AddVideo } from "../components/AddVideo";
import { ExerciseForm, ProcessingBadge, Transcript } from "../components/ExerciseForm";

interface Data { client: Client; session: Session; exercises: Exercise[] }

export function SessionPage() {
  const { cid, sid } = useParams() as { cid: string; sid: string };
  const [data, setData] = useState<Data | null>(null);
  const [pickLibrary, setPickLibrary] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<{ janeSummary: string; sentTo: string } | null>(null);
  const [error, setError] = useState("");
  const base = `/api/clients/${cid}`;

  const load = useCallback(() => api<Data>(`${base}/sessions/${sid}`).then(setData), [base, sid]);
  useEffect(() => { load(); }, [load]);

  const drafts = (data?.exercises ?? []).filter((e) => e.status === "draft").sort((a, b) => a.order - b.order);
  const busy = drafts.some((e) => e.processing !== "ready" && e.processing !== "error");

  // Poll while videos are being processed.
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(load, 2500);
    return () => clearInterval(t);
  }, [busy, load]);

  const replace = (e: Exercise) => setData((d) => d && { ...d, exercises: d.exercises.map((x) => (x.id === e.id ? e : x)) });
  const patch = async (id: string, p: Partial<Fields> & { order?: number }) =>
    replace(await api<Exercise>(`${base}/exercises/${id}`, { method: "PATCH", body: p }));

  async function move(i: number, dir: -1 | 1) {
    const list = [...drafts];
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    await Promise.all(list.map((e, k) => (e.order !== k ? patch(e.id, { order: k }) : null)));
  }

  async function remove(id: string) {
    if (!confirm("Remove this exercise from the session? The video will be deleted.")) return;
    await api(`${base}/exercises/${id}`, { method: "DELETE" });
    load();
  }

  async function send() {
    setError("");
    if (!data) return;
    if (!confirm(`Send ${drafts.length} exercise${drafts.length > 1 ? "s" : ""} to ${data.client.email}?`)) return;
    setSending(true);
    try {
      const r = await api<{ janeSummary: string; sentTo: string }>(`${base}/sessions/${sid}/send`, { body: { order: drafts.map((e) => e.id) } });
      setSent(r);
      load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(false);
    }
  }

  if (!data) return <p className="muted">Loading…</p>;
  const alreadySent = !!data.session.sentAt;

  if (sent || alreadySent) {
    const summary = sent?.janeSummary ?? data.session.janeSummary ?? "";
    return (
      <>
        <Link to={`/clients/${cid}`} className="back">‹ {data.client.name}</Link>
        <div className="card success">
          <h1>Sent ✓</h1>
          <p>{sent ? <>The program was emailed to <strong>{sent.sentTo}</strong>.</> : <>This session was sent on {new Date(data.session.sentAt!).toLocaleString("en-CA")}.</>}</p>
        </div>
        <JaneBox text={summary} />
        <div className="row">
          <Link className="btn" to={`/clients/${cid}`}>View client's program</Link>
          <Link className="btn" to="/">Back to clients</Link>
        </div>
      </>
    );
  }

  return (
    <>
      <Link to={`/clients/${cid}`} className="back">‹ {data.client.name}</Link>
      <h1>New session</h1>
      <p className="muted small">Film one video per exercise. Say the exercise name, sets, reps, hold, tempo and how often, as you normally would.</p>

      {drafts.map((e, i) => (
        <DraftCard key={e.id} e={e} index={i} count={drafts.length}
          onPatch={(p) => patch(e.id, p)}
          onMove={(d) => move(i, d)}
          onRemove={() => remove(e.id)}
          onRerun={async (t) => replace(await api<Exercise>(`${base}/exercises/${e.id}/reextract`, { body: { transcript: t } }))}
          onRetry={async () => { replace(await api<Exercise>(`${base}/exercises/${e.id}/process`, { method: "POST" })); }} />
      ))}

      <div className="card add-card">
        <AddVideo
          filmLabel={drafts.length ? "Film next exercise" : "Film exercise"}
          create={async (contentType) => {
            const r = await api<{ exercise: Exercise; uploadUrl: string }>(`${base}/sessions/${sid}/exercises`, { body: { contentType } });
            setData((d) => d && { ...d, exercises: [...d.exercises, r.exercise] });
            return { id: r.exercise.id, uploadUrl: r.uploadUrl };
          }}
          process={async (id) => { replace(await api<Exercise>(`${base}/exercises/${id}/process`, { method: "POST" })); }}
          extra={<button className="btn" onClick={() => setPickLibrary(true)}>From library</button>}
        />
      </div>

      {pickLibrary && (
        <LibraryPicker onClose={() => setPickLibrary(false)} onPick={async (libraryId) => {
          setPickLibrary(false);
          await api(`${base}/sessions/${sid}/exercises`, { body: { libraryId } });
          load();
        }} />
      )}

      {drafts.length > 0 && (
        <div className="send-bar">
          {error && <p className="error">{error}</p>}
          <div className="row">
            <a className="btn" href={`${base}/preview?session=${sid}`} target="_blank" rel="noreferrer">Preview email</a>
            <button className="btn primary big grow" disabled={busy || sending} onClick={send}>
              {sending ? "Sending…" : busy ? "Waiting for videos…" : `Send to ${data.client.name.split(" ")[0]}`}
            </button>
          </div>
          <p className="hint">The email will include all of {data.client.name.split(" ")[0]}'s current exercises, with this session's added.</p>
        </div>
      )}
    </>
  );
}

function DraftCard({ e, index, count, onPatch, onMove, onRemove, onRerun, onRetry }: {
  e: Exercise; index: number; count: number;
  onPatch: (p: Partial<Fields>) => void; onMove: (d: -1 | 1) => void; onRemove: () => void;
  onRerun: (t: string) => Promise<void>; onRetry: () => Promise<void>;
}) {
  const ready = e.processing === "ready" || e.processing === "error";
  return (
    <div className="card exercise">
      <div className="row between">
        <strong>{index + 1}. {e.name || "New exercise"}</strong>
        <div className="row tight">
          <button className="icon-btn" aria-label="Move up" disabled={index === 0} onClick={() => onMove(-1)}>↑</button>
          <button className="icon-btn" aria-label="Move down" disabled={index === count - 1} onClick={() => onMove(1)}>↓</button>
          <button className="icon-btn danger" aria-label="Remove" onClick={onRemove}>✕</button>
        </div>
      </div>
      {e.videoUrl && <video className="clip" src={e.videoUrl} controls playsInline preload="metadata" />}
      {e.libraryId && <p className="tag">From library</p>}
      <ProcessingBadge p={e.processing} error={e.processingError} />
      {e.processing === "error" && <button className="btn small" onClick={onRetry}>Try again</button>}
      {ready && (
        <>
          <ExerciseForm value={e} uncertain={e.uncertain} onSave={onPatch} />
          {e.transcript !== undefined && <Transcript text={e.transcript} onRerun={onRerun} />}
        </>
      )}
    </div>
  );
}

function LibraryPicker({ onPick, onClose }: { onPick: (id: string) => void; onClose: () => void }) {
  const [items, setItems] = useState<VideoItem[] | null>(null);
  const [q, setQ] = useState("");
  useEffect(() => { api<VideoItem[]>("/api/library").then(setItems); }, []);
  const list = (items ?? []).filter((i) => i.processing === "ready" && i.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="row between"><h2>Add from library</h2><button className="btn small" onClick={onClose}>Close</button></div>
        <input className="search" placeholder="Search library" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        {items === null ? <p className="muted">Loading…</p> : list.length === 0 ? (
          <p className="muted">No library exercises yet. Film some in the Library tab.</p>
        ) : (
          <ul className="list">
            {list.map((i) => (
              <li key={i.id}>
                <button className="list-main as-button" onClick={() => onPick(i.id)}>
                  <strong>{i.name}</strong>
                  <span className="muted small">{dosage(i) || "No default dosage"}{i.videoUrl ? "" : " · no video"}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="hint">You can adjust the numbers for this client after adding.</p>
      </div>
    </div>
  );
}

export function JaneBox({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="card">
      <div className="row between">
        <h2>For your Jane chart note</h2>
        <button className="btn primary small" onClick={async () => { setCopied(await copyText(text)); setTimeout(() => setCopied(false), 2000); }}>
          {copied ? "Copied ✓" : "Copy"}
        </button>
      </div>
      <pre className="jane">{text}</pre>
    </div>
  );
}
