import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, copyText, dosage, fmtDate, type Client, type Exercise, type Fields, type Session } from "../api";
import { ExerciseForm } from "../components/ExerciseForm";
import { JaneBox } from "./SessionPage";

interface Data { client: Client; exercises: Exercise[]; sessions: Session[] }

export function ClientPage() {
  const { cid } = useParams() as { cid: string };
  const [data, setData] = useState<Data | null>(null);
  const [tab, setTab] = useState<"current" | "history" | "sessions">("current");
  const [editing, setEditing] = useState<Exercise | null>(null);
  const [msg, setMsg] = useState("");
  const [jane, setJane] = useState("");
  const nav = useNavigate();
  const base = `/api/clients/${cid}`;

  const load = useCallback(() => api<Data>(base).then(setData), [base]);
  useEffect(() => { load(); }, [load]);

  if (!data) return <p className="muted">Loading…</p>;
  const { client } = data;
  const current = data.exercises.filter((e) => e.status === "active").sort((a, b) => (a.activatedAt ?? "").localeCompare(b.activatedAt ?? "") || a.order - b.order);
  const all = [...data.exercises].sort((a, b) => (b.activatedAt ?? "").localeCompare(a.activatedAt ?? ""));
  const link = `${location.origin}/p/${client.accessToken}`;

  const flash = (m: string) => { setMsg(m); setTimeout(() => setMsg(""), 2500); };
  const patch = async (id: string, p: Record<string, unknown>) => {
    const e = await api<Exercise>(`${base}/exercises/${id}`, { method: "PATCH", body: p });
    setData((d) => d && { ...d, exercises: d.exercises.map((x) => (x.id === id ? e : x)) });
    if (editing?.id === id) setEditing(e);
    return e;
  };

  async function newSession() {
    const s = await api<Session>(`${base}/sessions`, { method: "POST" });
    nav(`/clients/${cid}/session/${s.id}`);
  }
  async function resend() {
    if (!confirm(`Email ${client.name.split(" ")[0]}'s current program (${current.length} exercises) to ${client.email}?`)) return;
    const r = await api<{ janeSummary: string }>(`${base}/resend`, { method: "POST" });
    setJane(r.janeSummary);
    flash("Program emailed ✓");
    load();
  }

  return (
    <>
      <Link to="/" className="back">‹ Clients</Link>
      <div className="row between wrap">
        <div>
          <h1>{client.name}</h1>
          <p className="muted small">{client.email}{client.archived && " · archived"}</p>
        </div>
        <button className="btn primary" onClick={newSession}>New session</button>
      </div>
      <div className="row wrap">
        <button className="btn small" disabled={!current.length} onClick={resend}>Re-send program</button>
        <button className="btn small" onClick={async () => flash((await copyText(link)) ? "Private link copied ✓" : link)}>Copy client link</button>
        <a className="btn small" href={`/api/portal/${client.accessToken}/program.pdf`} target="_blank" rel="noreferrer">PDF</a>
        <ClientMenu client={client} onChange={load} />
      </div>
      {msg && <p className="flash">{msg}</p>}
      {jane && <JaneBox text={jane} />}

      <div className="tabs">
        <button className={tab === "current" ? "on" : ""} onClick={() => setTab("current")}>Current ({current.length})</button>
        <button className={tab === "history" ? "on" : ""} onClick={() => setTab("history")}>History</button>
        <button className={tab === "sessions" ? "on" : ""} onClick={() => setTab("sessions")}>Sessions</button>
      </div>

      {tab === "current" && (current.length === 0 ? <p className="muted">No current exercises. Start a new session to film some.</p> :
        current.map((e, i) => (
          <div key={e.id} className="card exercise">
            <div className="row between">
              <strong>{i + 1}. {e.name}</strong>
              <span className="muted small">since {fmtDate(e.activatedAt)}</span>
            </div>
            <div className="dosage">{dosage(e)}</div>
            {e.cues.length > 0 && <ul className="cues">{e.cues.map((c, k) => <li key={k}>{c}</li>)}</ul>}
            {e.notes && <p className="note">{e.notes}</p>}
            <VideoLine e={e} onKeep={(keep) => patch(e.id, { keepVideo: keep })} />
            <div className="row wrap">
              <button className="btn small" onClick={() => setEditing(e)}>Edit / progress</button>
              <button className="btn small" onClick={() => { if (confirm(`Remove "${e.name}" from the current program? It stays in History.`)) patch(e.id, { status: "retired" }); }}>Retire</button>
              <button className="btn small ghost" onClick={async () => { await api(`${base}/exercises/${e.id}/save-to-library`, { method: "POST" }); flash("Saved to library (text only) ✓"); }}>Save to library</button>
            </div>
          </div>
        )))}

      {tab === "history" && (all.length === 0 ? <p className="muted">Nothing yet.</p> : (
        <ul className="history">
          {all.map((e) => (
            <li key={e.id} className={e.status}>
              <div className="row between">
                <strong>{e.name}</strong>
                <span className={"tag " + e.status}>{e.status === "active" ? "current" : "retired"}</span>
              </div>
              <div className="muted small">{dosage(e)}</div>
              <ul className="timeline">
                {e.history.map((h, k) => <li key={k}><span>{fmtDate(h.at)}</span> {h.type}{h.detail ? `: ${h.detail}` : ""}</li>)}
              </ul>
              <div className="row">
                {e.status === "retired"
                  ? <button className="btn small" onClick={() => patch(e.id, { status: "active" })}>Make current again</button>
                  : <button className="btn small" onClick={() => setEditing(e)}>Edit</button>}
              </div>
            </li>
          ))}
        </ul>
      ))}

      {tab === "sessions" && (data.sessions.length === 0 ? <p className="muted">No sessions yet.</p> : (
        <ul className="list">
          {data.sessions.map((s) => (
            <li key={s.id}>
              <Link to={`/clients/${cid}/session/${s.id}`} className="list-main">
                <strong>{fmtDate(s.createdAt)}</strong>
                <span className="muted small">{s.sentAt ? "Sent" : "Not sent (draft)"}</span>
              </Link>
              {s.janeSummary && <button className="btn small" onClick={async () => flash((await copyText(s.janeSummary!)) ? "Jane summary copied ✓" : "Copy failed")}>Copy for Jane</button>}
            </li>
          ))}
        </ul>
      ))}

      {editing && (
        <div className="sheet-backdrop" onClick={() => setEditing(null)}>
          <div className="sheet" onClick={(ev) => ev.stopPropagation()}>
            <div className="row between"><h2>Edit exercise</h2><button className="btn small primary" onClick={() => { setEditing(null); load(); }}>Done</button></div>
            {editing.videoUrl && <video className="clip" src={editing.videoUrl} controls playsInline preload="metadata" />}
            <ExerciseForm value={editing} onSave={(p: Partial<Fields>) => patch(editing.id, p)} />
            <p className="hint">Changes are saved and logged in History. Use “Re-send program” to email the update.</p>
          </div>
        </div>
      )}
    </>
  );
}

function VideoLine({ e, onKeep }: { e: Exercise; onKeep: (keep: boolean) => void }) {
  if (e.videoExpired) return <p className="muted small">Video deleted after 1 year.</p>;
  if (!e.videoUrl) return null;
  return (
    <>
      <video className="clip" src={e.videoUrl} controls playsInline preload="metadata" />
      {e.videoKey && (
        <label className="check small">
          <input type="checkbox" checked={e.keepVideo} onChange={(ev) => onKeep(ev.target.checked)} />
          <span>Keep video past {fmtDate(e.videoExpiresAt)}</span>
        </label>
      )}
    </>
  );
}

function ClientMenu({ client, onChange }: { client: Client; onChange: () => void }) {
  const [open, setOpen] = useState(false);
  const base = `/api/clients/${client.id}`;
  if (!open) return <button className="btn small ghost" onClick={() => setOpen(true)}>More…</button>;
  return (
    <div className="card menu">
      <EditClient client={client} onSaved={() => { setOpen(false); onChange(); }} />
      <div className="row wrap">
        <button className="btn small" onClick={async () => {
          if (!confirm("Create a new private link? The old link will stop working.")) return;
          await api(base, { method: "PATCH", body: { rotateLink: true } }); onChange(); setOpen(false);
        }}>Reset private link</button>
        <button className="btn small" onClick={async () => {
          await api(base, { method: "PATCH", body: { archived: !client.archived } }); onChange(); setOpen(false);
        }}>{client.archived ? "Unarchive client" : "Archive client (disables link)"}</button>
        <button className="btn small ghost" onClick={() => setOpen(false)}>Close</button>
      </div>
    </div>
  );
}

function EditClient({ client, onSaved }: { client: Client; onSaved: () => void }) {
  const [name, setName] = useState(client.name);
  const [email, setEmail] = useState(client.email);
  return (
    <form className="form" onSubmit={async (e) => { e.preventDefault(); await api(`/api/clients/${client.id}`, { method: "PATCH", body: { name, email } }); onSaved(); }}>
      <label className="field"><span>Name</span><input value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label className="field"><span>Email</span><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      <button className="btn small primary">Save details</button>
    </form>
  );
}
