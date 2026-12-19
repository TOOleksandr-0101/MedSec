import { useState, type FormEvent } from "react";
import { Check, Eye, LockKeyhole, ShieldCheck } from "lucide-react";
import { request } from "../api";
import { useOperation, useResource } from "../hooks";
import {
  claimLabels,
  claimNames,
  displayValue,
  mandatoryClaims,
  type ClaimName,
  type Credential,
  type Grant,
  type Organization,
} from "../types";
import {
  date,
  Empty,
  ErrorNotice,
  Field,
  FormAction,
  Modal,
  Spinner,
  Status,
} from "../components/ui";
export function DisclosurePreview({
  credential,
  selected,
}: {
  credential: Credential;
  selected: ClaimName[];
}) {
  return (
    <div className="disclosure-preview">
      <section>
        <h3>
          <Eye size={17} />
          What you are sharing
        </h3>
        {claimNames
          .filter((name) => selected.includes(name))
          .map((name) => (
            <div key={name}>
              <span>{claimLabels[name]}</span>
              <strong>{displayValue(credential.claims[name])}</strong>
            </div>
          ))}
      </section>
      <section>
        <h3>
          <LockKeyhole size={17} />
          What stays private
        </h3>
        {claimNames
          .filter((name) => !selected.includes(name))
          .map((name) => (
            <p key={name}>{claimLabels[name]}</p>
          ))}
        <p>Diagnosis codes</p>
        <p>Clinical notes</p>
        <p>Examining physician</p>
      </section>
    </div>
  );
}
export function ShareForm({
  credential,
  close,
  done,
}: {
  credential: Credential;
  close: () => void;
  done: () => void;
}) {
  const organizations = useResource<{ organizations: Organization[] }>(
    "/organizations?type=university",
  );
  const [universityId, setUniversityId] = useState("");
  const [duration, setDuration] = useState(7);
  const [selected, setSelected] = useState<ClaimName[]>([...mandatoryClaims]);
  const operation = useOperation();
  function toggle(name: ClaimName) {
    if (mandatoryClaims.includes(name)) return;
    setSelected((current) =>
      current.includes(name)
        ? current.filter((value) => value !== name)
        : [...current, name],
    );
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    await operation.run(async (signal) => {
      await request("/grants", {
        method: "POST",
        body: {
          credentialId: credential.id,
          universityId,
          disclosedClaims: selected,
          durationDays: duration,
        },
        signal,
      });
      if (!signal.aborted) {
        done();
        close();
      }
    });
  }
  return (
    <Modal title="Share on your terms" close={close}>
      <form onSubmit={submit}>
        <p className="muted">
          Choose exactly what this university can see from your medical fitness
          certificate.
        </p>
        <div className="form-grid">
          <Field label="University">
            <select
              required
              value={universityId}
              onChange={(event) => setUniversityId(event.target.value)}
              disabled={organizations.loading}
            >
              <option value="">Select a university</option>
              {organizations.data?.organizations.map((org) => (
                <option key={org.id} value={org.id}>
                  {org.name}
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="Access duration"
            hint={`1–90 days. Capped at credential expiry on ${date(credential.expiresAt)}.`}
          >
            <div className="input-unit">
              <input
                type="number"
                min={1}
                max={90}
                step={1}
                required
                value={duration}
                onChange={(event) => setDuration(Number(event.target.value))}
              />
              <span>days</span>
            </div>
          </Field>
        </div>
        <ErrorNotice error={organizations.error} />
        <div className="form-section">
          <ShieldCheck size={18} />
          <strong>Choose disclosed claims</strong>
        </div>
        <div className="claim-choices">
          {claimNames.map((name) => (
            <label key={name}>
              <input
                type="checkbox"
                checked={selected.includes(name)}
                disabled={mandatoryClaims.includes(name)}
                onChange={() => toggle(name)}
              />
              <span>{claimLabels[name]}</span>
              {mandatoryClaims.includes(name) && <small>Required</small>}
            </label>
          ))}
        </div>
        <DisclosurePreview credential={credential} selected={selected} />
        <div className="notice warning">
          <LockKeyhole size={18} />
          <p>
            Revoking access blocks future access through MedSec. It cannot erase
            copies that a university has already received.
          </p>
        </div>
        <ErrorNotice error={operation.error} />
        <div className="form-footer">
          <button className="button secondary" type="button" onClick={close}>
            Cancel
          </button>
          <FormAction
            busy={operation.busy || !organizations.data?.organizations.length}
          >
            Grant access
          </FormAction>
        </div>
      </form>
    </Modal>
  );
}
export default function Permissions() {
  const resource = useResource<{ grants: Grant[] }>("/grants", 10000);
  const [filter, setFilter] = useState("active");
  const [revoke, setRevoke] = useState<Grant | null>(null);
  const operation = useOperation();
  const grants =
    resource.data?.grants.filter((grant) => grant.status === filter) ?? [];
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">CONSENT & CONTROL</span>
          <h1>Access permissions</h1>
          <p>See who has access and take it back whenever you need.</p>
        </div>
      </div>
      <div className="tabs" aria-label="Permission status">
        {["active", "revoked", "expired"].map((status) => (
          <button
            key={status}
            className={filter === status ? "active" : ""}
            onClick={() => setFilter(status)}
          >
            {status[0].toUpperCase() + status.slice(1)}
          </button>
        ))}
      </div>
      <ErrorNotice error={resource.error} />
      {resource.loading ? (
        <Spinner />
      ) : !grants.length ? (
        <Empty title={`No ${filter} permissions`}>
          Share a credential from My credentials to give a university
          time-limited access.
        </Empty>
      ) : (
        <div className="panel">
          {grants.map((grant) => (
            <article className="permission-row" key={grant.id}>
              <span className="document-icon">
                <Eye size={23} />
              </span>
              <div className="grow">
                <h3>{grant.university.name}</h3>
                <p>
                  {grant.disclosedClaims
                    .map((name) => claimLabels[name])
                    .join(" · ")}
                </p>
                <small>
                  Created {date(grant.createdAt)} · Expires{" "}
                  {date(grant.expiresAt)}
                </small>
              </div>
              <Status value={grant.status} />
              {grant.status === "active" && (
                <button
                  className="button secondary small"
                  onClick={() => setRevoke(grant)}
                >
                  Revoke access
                </button>
              )}
            </article>
          ))}
        </div>
      )}
      {revoke && (
        <Modal title="Revoke university access?" close={() => setRevoke(null)}>
          <p className="muted">
            {revoke.university.name} will lose access to this presentation.
            Previously disclosed copies cannot be erased.
          </p>
          <ErrorNotice error={operation.error} />
          <div className="form-footer">
            <button
              className="button secondary"
              onClick={() => setRevoke(null)}
            >
              Keep access
            </button>
            <button
              className="button danger-button"
              disabled={operation.busy}
              onClick={() =>
                void operation.run(async (signal) => {
                  await request(`/grants/${revoke.id}/revoke`, {
                    method: "POST",
                    signal,
                  });
                  if (!signal.aborted) {
                    setRevoke(null);
                    resource.refresh();
                  }
                })
              }
            >
              <Check size={16} />
              {operation.busy ? "Revoking…" : "Confirm revocation"}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
