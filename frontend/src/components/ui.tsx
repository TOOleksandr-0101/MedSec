import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock3,
  Loader2,
  LockKeyhole,
  ShieldCheck,
  X,
} from "lucide-react";
import { ApiError, request } from "../api";
import type { Anchor, Health, Verification } from "../types";
export const date = (value: string) =>
  new Intl.DateTimeFormat("en-GB", { dateStyle: "medium" }).format(
    new Date(value),
  );
export const time = (value: string) =>
  new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
export function Brand() {
  return (
    <span className="brand">
      <span className="brand-mark">
        <ShieldCheck size={24} />
      </span>
      MedSec<span className="brand-dot">.</span>
    </span>
  );
}
export function Spinner({
  label = "Loading your workspace…",
}: {
  label?: string;
}) {
  return (
    <div className="loading" role="status">
      <Loader2 className="spin" size={22} />
      {label}
    </div>
  );
}
export function Badge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: string;
}) {
  return (
    <span className={`badge ${tone}`}>
      <span className="status-dot" />
      {children}
    </span>
  );
}
export function Status({ value }: { value: string }) {
  const tone = ["active", "VALID", "PASS", "SUCCESS"].includes(value)
    ? "green"
    : ["INVALID", "FAIL", "revoked", "failed", "DENIED", "FAILURE"].includes(
          value,
        )
      ? "red"
      : "amber";
  return <Badge tone={tone}>{value.replaceAll("_", " ")}</Badge>;
}
export function ErrorNotice({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <div className="notice error" role="alert">
      <AlertCircle size={19} />
      <div>
        <strong>
          {error instanceof Error
            ? error.message
            : "Something went wrong. Please try again."}
        </strong>
        {error instanceof ApiError && (
          <>
            {error.details?.map((detail, index) => (
              <p key={index}>
                {detail.path} · {detail.message}
              </p>
            ))}
            {error.requestId && <small>Reference {error.requestId}</small>}
          </>
        )}
      </div>
    </div>
  );
}
export function Empty({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <ShieldCheck size={28} />
      </div>
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  );
}
export function Modal({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => {
      element?.close();
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      className="modal"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
      aria-labelledby="modal-title"
    >
      <header>
        <div>
          <span className="eyebrow">MEDSEC WORKSPACE</span>
          <h2 id="modal-title">{title}</h2>
        </div>
        <button
          className="icon-button"
          onClick={close}
          aria-label="Close dialog"
        >
          <X size={21} />
        </button>
      </header>
      {children}
    </dialog>
  );
}
export function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}
export function FormAction({
  busy,
  children,
}: {
  busy: boolean;
  children: ReactNode;
}) {
  return (
    <button className="button primary" type="submit" disabled={busy}>
      {busy ? <Loader2 className="spin" size={17} /> : <Check size={17} />}{" "}
      {busy ? "Saving…" : children}
    </button>
  );
}
export function NetworkStatus() {
  const [health, setHealth] = useState<Health | null>(null);
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function check() {
      try {
        const data = await request<Health>("/health", {
          signal: controller.signal,
        });
        if (!controller.signal.aborted) {
          setHealth(data);
          setOffline(false);
        }
      } catch {
        if (!controller.signal.aborted) setOffline(true);
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(check, 15000);
      }
    }
    void check();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, []);
  const chain = health?.blockchain;
  const label = offline
    ? "Backend disconnected"
    : !health
      ? "Connecting…"
      : !chain?.reachable
        ? "Blockchain service disconnected"
        : chain.mode === "simulation"
          ? "SIMULATED — not on Zcash"
          : `Zcash ${chain.network ?? "connected"}`;
  return (
    <div className="network">
      <span
        className={`network-dot ${chain?.reachable && chain.mode !== "simulation" && !offline ? "online" : ""}`}
      />
      <span>{label}</span>
    </div>
  );
}
export function AnchorDetails({ anchor }: { anchor: Anchor }) {
  const simulated = anchor.mode === "simulation";
  const explorer =
    !simulated && anchor.explorerUrl && /^https:\/\//i.test(anchor.explorerUrl)
      ? anchor.explorerUrl
      : null;
  return (
    <div className="anchor-box">
      <div className="section-heading">
        <span>
          <ShieldCheck size={17} /> Blockchain registration
        </span>
        <Badge
          tone={
            simulated
              ? "amber"
              : anchor.status === "confirmed"
                ? "green"
                : "neutral"
          }
        >
          {simulated
            ? "SIMULATED — not on Zcash"
            : anchor.status.replaceAll("_", " ")}
        </Badge>
      </div>
      {simulated && (
        <p>Simulation status · {anchor.status.replaceAll("_", " ")}</p>
      )}
      {anchor.status === "submitted" && (
        <p>
          <Clock3 size={15} /> Waiting for confirmation. Status refreshes every
          5 seconds.
        </p>
      )}
      {anchor.status === "failed" && (
        <p>Registration failed. The clinic can retry.</p>
      )}
      {anchor.mode && !simulated && (
        <p>
          {anchor.mode} · {anchor.network}
          {anchor.txid ? ` · ${anchor.confirmations} confirmation(s)` : ""}
        </p>
      )}
      {anchor.txid && !simulated && <code className="hash">{anchor.txid}</code>}
      {explorer && (
        <a
          href={explorer}
          target="_blank"
          rel="noreferrer"
          className="text-link"
        >
          View transaction <ArrowUpRight size={15} />
        </a>
      )}
    </div>
  );
}
export function VerificationView({
  verification,
}: {
  verification: Verification;
}) {
  return (
    <div className="verification-result">
      <div
        className={`result-banner ${verification.result === "VALID" ? "green" : verification.result === "INVALID" ? "red" : "amber"}`}
      >
        <ShieldCheck size={28} />
        <div>
          <span className="eyebrow">DOCUMENT AUTHENTICITY</span>
          <h3>{verification.result}</h3>
          <p>
            {verification.result === "VALID"
              ? "All seven verification checks passed."
              : verification.result === "INVALID"
                ? "At least one verification check failed."
                : "Verification could not be fully confirmed."}
          </p>
        </div>
      </div>
      {verification.blockchain?.mode === "simulation" && (
        <div className="notice warning">SIMULATED — not on Zcash</div>
      )}
      <div className="checks">
        {verification.checks.map((check) => (
          <div className="check-row" key={check.name}>
            <span
              className={`check-icon ${check.status === "PASS" ? "green" : check.status === "FAIL" ? "red" : "amber"}`}
            >
              {check.status === "PASS" ? (
                <CheckCircle2 size={19} />
              ) : (
                <AlertCircle size={19} />
              )}
            </span>
            <div>
              <strong>{check.name.replaceAll("_", " ")}</strong>
              <p>{check.detail}</p>
            </div>
            <Status value={check.status} />
          </div>
        ))}
      </div>
      {verification.verifiedClaims?.fitForStudy !== undefined && (
        <div className="notice">
          <LockKeyhole size={19} />
          <div>
            Medical eligibility ·{" "}
            <strong>
              {verification.verifiedClaims.fitForStudy
                ? "Fit for study"
                : "Not fit for study"}
            </strong>
            <p>
              Eligibility is a medical claim. The result above describes
              document authenticity.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
