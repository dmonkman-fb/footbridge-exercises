import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { api, ApiError, dosage, fmtDate, type Fields } from "../api";

interface PortalData {
  clinicName: string;
  therapistName: string;
  clientFirstName: string;
  updatedAt?: string;
  exercises: (Fields & { id: string; videoUrl: string | null; videoExpired?: boolean })[];
}

/** What the client sees: their current program only. */
export function Portal() {
  const { token } = useParams() as { token: string };
  const [data, setData] = useState<PortalData | null>(null);
  const [error, setError] = useState<{ status: number; message: string } | null>(null);

  useEffect(() => {
    api<PortalData>(`/api/portal/${token}`).then(setData).catch((e: ApiError) => setError({ status: e.status, message: e.message }));
  }, [token]);

  if (error) {
    return (
      <div className="portal">
        <div className="card narrow">
          <h1>Your exercises</h1>
          <p>{error.message}</p>
          {error.status === 401 && <a className="btn primary" href="/login">Sign in with your email</a>}
        </div>
      </div>
    );
  }
  if (!data) return <div className="portal center muted">Loading…</div>;

  return (
    <div className="portal">
      <header className="portal-head">
        <div className="eyebrow">{data.clinicName}</div>
        <h1>Hi {data.clientFirstName}, here's your home program</h1>
        {data.updatedAt && <p className="muted small">Updated {fmtDate(data.updatedAt)}</p>}
        <div className="row wrap no-print">
          <a className="btn" href={`/api/portal/${token}/program.pdf`} target="_blank" rel="noreferrer">Download PDF</a>
          <button className="btn" onClick={() => print()}>Print</button>
        </div>
      </header>
      {data.exercises.length === 0 && <p className="muted">You have no exercises right now.</p>}
      {data.exercises.map((e, i) => (
        <section key={e.id} className="card exercise">
          <h2>{i + 1}. {e.name}</h2>
          {e.videoUrl && <video className="clip no-print" src={e.videoUrl} controls playsInline preload="metadata" />}
          {e.videoExpired && <p className="muted small">The video for this exercise is no longer available.</p>}
          <div className="dosage">{dosage(e)}</div>
          {e.cues.length > 0 && <ul className="cues">{e.cues.map((c, k) => <li key={k}>{c}</li>)}</ul>}
          {e.notes && <p className="note">{e.notes}</p>}
        </section>
      ))}
      <footer className="portal-foot">
        <p>Stop and contact {data.therapistName === "Your physiotherapist" ? "your physiotherapist" : data.therapistName} if an exercise causes sharp or increasing pain.</p>
        <p className="muted small no-print">This page is private to you. Lost the link? Sign in at <a href="/login">{location.host}/login</a> with your email.
          {token === "me" && <> · <button className="linkish" onClick={async () => { await api("/api/auth/logout", { method: "POST" }); location.href = "/login"; }}>Sign out</button></>}
        </p>
      </footer>
    </div>
  );
}
