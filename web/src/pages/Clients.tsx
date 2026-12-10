import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, fmtDate, type Client, type Session } from "../api";

export function Clients() {
  const [clients, setClients] = useState<Client[] | null>(null);
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const nav = useNavigate();

  useEffect(() => { api<Client[]>("/api/clients").then(setClients); }, []);

  const list = (clients ?? [])
    .filter((c) => showArchived || !c.archived)
    .filter((c) => (c.name + " " + c.email).toLowerCase().includes(q.toLowerCase()));

  async function startSession(c: Client) {
    const s = await api<Session>(`/api/clients/${c.id}/sessions`, { method: "POST" });
    nav(`/clients/${c.id}/session/${s.id}`);
  }

  return (
    <>
      <div className="row between">
        <h1>Clients</h1>
        <button className="btn primary" onClick={() => setAdding(true)}>+ New client</button>
      </div>
      {adding && <NewClient onCancel={() => setAdding(false)} onCreated={(c) => { setAdding(false); startSession(c); }} />}
      <input className="search" placeholder="Search clients" value={q} onChange={(e) => setQ(e.target.value)} />
      {clients === null ? <p className="muted">Loading…</p> : list.length === 0 ? (
        <p className="muted">{clients.length ? "No matches." : "No clients yet. Add your first client to start filming."}</p>
      ) : (
        <ul className="list">
          {list.map((c) => (
            <li key={c.id}>
              <Link to={`/clients/${c.id}`} className="list-main">
                <strong>{c.name}</strong>{c.archived && <span className="tag">archived</span>}
                <span className="muted small">{c.email}{c.lastSentAt ? ` · last sent ${fmtDate(c.lastSentAt)}` : ""}</span>
              </Link>
              {!c.archived && <button className="btn small" onClick={() => startSession(c)}>New session</button>}
            </li>
          ))}
        </ul>
      )}
      <label className="check muted small"><input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Show archived clients</label>
    </>
  );
}

function NewClient({ onCancel, onCreated }: { onCancel: () => void; onCreated: (c: Client) => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState("");
  return (
    <form className="card form" onSubmit={async (e) => {
      e.preventDefault();
      try { onCreated(await api<Client>("/api/clients", { body: { name, email, consent } })); } catch (err) { setError((err as Error).message); }
    }}>
      <h2>New client</h2>
      <label className="field"><span>Full name</span><input required value={name} onChange={(e) => setName(e.target.value)} autoFocus /></label>
      <label className="field"><span>Email</span><input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      <label className="check">
        <input type="checkbox" required checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <span>Client has consented to being filmed and to their videos being stored securely for up to 1 year and emailed to them as a private link.</span>
      </label>
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
        <button className="btn primary">Add and start session</button>
      </div>
    </form>
  );
}
