import { useEffect, useState } from "react";
import { Link, NavLink, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { api } from "./api";
import { Login } from "./pages/Login";
import { Clients } from "./pages/Clients";
import { ClientPage } from "./pages/ClientPage";
import { SessionPage } from "./pages/SessionPage";
import { Library } from "./pages/Library";
import { LibraryItemPage } from "./pages/LibraryItemPage";
import { Portal } from "./pages/Portal";

export function App() {
  const loc = useLocation();
  if (loc.pathname.startsWith("/p/")) return <Routes><Route path="/p/:token" element={<Portal />} /></Routes>;
  if (loc.pathname.startsWith("/login")) return <Login />;
  return <AdminShell />;
}

function AdminShell() {
  const [me, setMe] = useState<{ role: string | null; demo: boolean; banner: string | null } | null>(null);
  const nav = useNavigate();
  useEffect(() => {
    api<{ role: string | null; demo: boolean; banner: string | null }>("/api/me").then((m) => {
      if (m.role === "client") nav("/p/me", { replace: true });
      else if (m.role !== "admin") nav("/login", { replace: true });
      else setMe(m);
    });
  }, [nav]);
  if (!me) return <div className="page center muted">Loading…</div>;
  return (
    <>
      <header className="topbar">
        <Link to="/" className="brand">Footbridge <span>Exercises</span></Link>
        <nav>
          <NavLink to="/" end>Clients</NavLink>
          <NavLink to="/library">Library</NavLink>
        </nav>
      </header>
      {me.banner && <div className="test-banner">{me.banner}</div>}
      {me.demo && <div className="demo-banner">Demo mode: sample data only. Emails are saved, not sent.</div>}
      <main className="page">
        <Routes>
          <Route path="/" element={<Clients />} />
          <Route path="/clients/:cid" element={<ClientPage />} />
          <Route path="/clients/:cid/session/:sid" element={<SessionPage />} />
          <Route path="/library" element={<Library />} />
          <Route path="/library/:id" element={<LibraryItemPage />} />
          <Route path="*" element={<p>Page not found. <Link to="/">Go to clients</Link></p>} />
        </Routes>
      </main>
    </>
  );
}
