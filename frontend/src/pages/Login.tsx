import { useState, type FormEvent } from "react";
import {
  ArrowRight,
  Building2,
  GraduationCap,
  LockKeyhole,
  ShieldCheck,
  Stethoscope,
} from "lucide-react";
import { useAuth } from "../auth";
import { Brand, ErrorNotice, NetworkStatus } from "../components/ui";
const accounts = [
  ["clinic@medsec.demo", "Clinic", Stethoscope],
  ["student@medsec.demo", "Student", GraduationCap],
  ["university@medsec.demo", "University", Building2],
] as const;
export default function Login() {
  const { login, message, retry } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await login(email, password);
    } catch (failure) {
      setError(failure);
    } finally {
      setPassword("");
      setBusy(false);
    }
  }
  return (
    <div className="login-page">
      <section className="login-story">
        <Brand />
        <div className="story-body">
          <span className="eyebrow">CARE WITHOUT OVERSHARING</span>
          <h1>
            Your health.
            <br />
            Your proof.
            <br />
            <em>Your choice.</em>
          </h1>
          <p>
            Share the proof that matters.
            <br />
            Keep your medical story private.
          </p>
          <div className="credential-illustration">
            <div className="illustration-top">
              <span className="illustration-symbol">
                <ShieldCheck size={28} />
              </span>
              <span>
                Medical fitness certificate
                <small>Issued by a trusted clinic</small>
              </span>
              <LockKeyhole size={18} />
            </div>
            <div className="illustration-line">
              <span>Full name</span>
              <span>Shared securely</span>
            </div>
            <div className="illustration-line">
              <span>Fitness for study</span>
              <span>Shared securely</span>
            </div>
            <div className="illustration-private">
              <LockKeyhole size={15} /> Clinical notes remain private
            </div>
          </div>
        </div>
        <footer>
          Prove eligibility. Protect privacy.<span>Anchored on Zcash</span>
        </footer>
      </section>
      <section className="login-form-panel">
        <div className="login-top">
          <span>Synthetic data only</span>
          <NetworkStatus />
        </div>
        <div className="login-content">
          <span className="eyebrow">WELCOME TO MEDSEC</span>
          <h2>
            A little proof.
            <br />A lot more privacy.
          </h2>
          <p className="muted">
            Sign in to your secure medical credential workspace.
          </p>
          {message && (
            <div className="notice warning">
              {message}
              <button className="text-link" onClick={retry}>
                Reconnect
              </button>
            </div>
          )}
          <form onSubmit={submit}>
            <FieldInput
              label="Email address"
              type="email"
              value={email}
              change={setEmail}
              autoComplete="username"
            />
            <FieldInput
              label="Password"
              type="password"
              value={password}
              change={setPassword}
              autoComplete="current-password"
            />
            <ErrorNotice error={error} />
            <button className="button primary full" disabled={busy}>
              {busy ? "Signing in…" : "Sign in to workspace"}
              <ArrowRight size={18} />
            </button>
          </form>
          <div className="demo-divider">
            <span>EXPLORE THE DEMO</span>
          </div>
          <div className="demo-accounts">
            {accounts.map(([address, label, Icon]) => (
              <button
                key={address}
                onClick={() => {
                  setEmail(address);
                  setPassword("");
                }}
                className={email === address ? "selected" : ""}
              >
                <Icon size={20} />
                {label}
              </button>
            ))}
          </div>
          <details className="other-accounts">
            <summary>Additional demo accounts</summary>
            {["student2@medsec.demo", "university2@medsec.demo"].map(
              (address) => (
                <button
                  key={address}
                  className="text-link"
                  onClick={() => setEmail(address)}
                >
                  {address}
                </button>
              ),
            )}
          </details>
          <p className="login-note">
            <LockKeyhole size={15} /> Use the local seed password provided by
            your team. Passwords are never included in this interface.
          </p>
        </div>
        <footer className="login-bottom">
          Zcash Build Weekend Kazakhstan 2026 <span>Hackathon prototype</span>
        </footer>
      </section>
    </div>
  );
}
function FieldInput({
  label,
  type,
  value,
  change,
  autoComplete,
}: {
  label: string;
  type: string;
  value: string;
  change: (value: string) => void;
  autoComplete: string;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type={type}
        value={value}
        onChange={(event) => change(event.target.value)}
        autoComplete={autoComplete}
        maxLength={type === "email" ? 254 : 256}
        required
        placeholder={
          type === "email" ? "you@medsec.demo" : "Enter your password"
        }
      />
    </label>
  );
}
