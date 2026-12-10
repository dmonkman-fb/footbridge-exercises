import { useState } from "react";
import { api } from "../api";

export function Login() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [demoLink, setDemoLink] = useState<string>();
  const [error, setError] = useState("");
  const expired = new URLSearchParams(location.search).has("expired");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    try {
      const r = await api<{ ok: boolean; demoLink?: string }>("/api/auth/request", { body: { email } });
      setDemoLink(r.demoLink);
      setSent(true);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="login">
      <div className="card narrow">
        <div className="eyebrow">Footbridge Clinic</div>
        <h1>Sign in</h1>
        {expired && <p className="error">That sign-in link has expired or was already used. Request a new one.</p>}
        {sent ? (
          <>
            <p>If <strong>{email}</strong> is registered, a sign-in link is on its way. Open it on this device.</p>
            {demoLink && <p className="demo-banner">Demo mode: <a href={demoLink}>open the sign-in link</a></p>}
            <button className="btn" onClick={() => setSent(false)}>Use a different email</button>
          </>
        ) : (
          <form onSubmit={submit} className="form">
            <label className="field">
              <span>Email</span>
              <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <button className="btn primary big">Email me a sign-in link</button>
            {error && <p className="error">{error}</p>}
            <p className="hint">Clients: use the email address your physiotherapist has on file to see your exercises.</p>
          </form>
        )}
      </div>
    </div>
  );
}
