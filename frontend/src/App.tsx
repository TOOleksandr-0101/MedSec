import { useState } from "react";
import {
  BrowserRouter,
  NavLink,
  Navigate,
  Route,
  Routes,
} from "react-router-dom";
import {
  Activity,
  Building2,
  ChevronRight,
  FileCheck2,
  GraduationCap,
  History,
  LockKeyhole,
  LogOut,
  Menu,
  ShieldCheck,
  Stethoscope,
  X,
} from "lucide-react";
import { AuthProvider, useAuth } from "./auth";
import { Brand, ErrorNotice, NetworkStatus, Spinner } from "./components/ui";
import Login from "./pages/Login";
import Credentials from "./pages/Credentials";
import Permissions from "./pages/Sharing";
import University from "./pages/University";
import Audit from "./pages/Audit";
function Workspace() {
  const { user, loading, logout } = useAuth();
  const [menu, setMenu] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState<unknown>(null);
  if (loading) return <Spinner label="Restoring your session…" />;
  if (!user) return <Login />;
  const clinic = user.role === "clinic";
  const student = user.role === "student";
  const Icon = clinic ? Stethoscope : student ? GraduationCap : Building2;
  const links = [
    {
      path: "/",
      label: student
        ? "My credentials"
        : clinic
          ? "Credentials"
          : "Shared credentials",
      icon: FileCheck2,
    },
    ...(student
      ? [
          {
            path: "/permissions",
            label: "Access permissions",
            icon: LockKeyhole,
          },
        ]
      : []),
    ...(!student && !clinic
      ? [{ path: "/verifications", label: "Verifications", icon: ShieldCheck }]
      : []),
    { path: "/history", label: "Access history", icon: History },
  ];
  async function signOut() {
    setSigningOut(true);
    setError(null);
    try {
      await logout();
    } catch (failure) {
      setError(failure);
    } finally {
      setSigningOut(false);
    }
  }
  return (
    <div className="app-shell" key={user.id}>
      <button
        className="mobile-toggle icon-button"
        onClick={() => setMenu(!menu)}
        aria-label={menu ? "Close navigation" : "Open navigation"}
        aria-expanded={menu}
      >
        {menu ? <X /> : <Menu />}
      </button>
      {menu && <div className="nav-scrim" onClick={() => setMenu(false)} />}
      <aside className={`sidebar ${menu ? "open" : ""}`}>
        <Brand />
        <div className="workspace-label">
          <span className="workspace-icon">
            <Icon size={18} />
          </span>
          <div>
            <strong>
              {clinic ? "Clinic" : student ? "Student" : "University"} workspace
            </strong>
            <span>Synthetic demo environment</span>
          </div>
        </div>
        <span className="nav-label">WORKSPACE</span>
        <nav>
          {links.map((link) => (
            <NavLink
              key={link.path}
              to={link.path}
              end={link.path === "/"}
              onClick={() => setMenu(false)}
            >
              <link.icon size={19} />
              {link.label}
              <ChevronRight size={15} />
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="privacy-note">
            <ShieldCheck size={23} />
            <strong>Share only what is needed.</strong>
            <p>Students control which claims each university can access.</p>
          </div>
          <div className="profile">
            <span className="avatar">{user.displayName.slice(0, 1)}</span>
            <div>
              <strong>{user.displayName}</strong>
              <small>{user.role}</small>
            </div>
            <button
              className="icon-button"
              title="Sign out"
              aria-label="Sign out"
              disabled={signingOut}
              onClick={() => void signOut()}
            >
              <LogOut size={18} />
            </button>
          </div>
        </div>
      </aside>
      <div className="workspace-main">
        <header className="topbar">
          <div>
            <Activity size={16} />
            <span>Secure credential exchange</span>
          </div>
          <NetworkStatus />
        </header>
        <main key={user.id} className="main-content">
          <ErrorNotice error={error} />
          <Routes>
            <Route
              path="/"
              element={clinic || student ? <Credentials /> : <University />}
            />
            <Route
              path="/permissions"
              element={student ? <Permissions /> : <Navigate to="/" replace />}
            />
            <Route
              path="/verifications"
              element={
                user.role === "university" ? (
                  <University history />
                ) : (
                  <Navigate to="/" replace />
                )
              }
            />
            <Route path="/history" element={<Audit />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          <footer className="workspace-footer">
            <span>MedSec · Prove eligibility. Protect privacy.</span>
            <span>Synthetic data · Hackathon prototype</span>
          </footer>
        </main>
      </div>
    </div>
  );
}
export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Workspace />
      </AuthProvider>
    </BrowserRouter>
  );
}
