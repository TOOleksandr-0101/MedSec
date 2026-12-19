import { useEffect, useState } from "react";
import {
  ArrowRight,
  FileCheck2,
  FlaskConical,
  LockKeyhole,
  ShieldCheck,
} from "lucide-react";
import { ApiError, request } from "../api";
import { useOperation, useResource } from "../hooks";
import { useAuth } from "../auth";
import { scheduleDeadline, usePresentationAccess } from "../usePresentation";
import {
  claimLabels,
  displayValue,
  modifiedPresentation,
  type ClaimName,
  type Grant,
  type Presentation,
  type Verification,
} from "../types";
import {
  date,
  Empty,
  ErrorNotice,
  Modal,
  Spinner,
  Status,
  VerificationView,
} from "../components/ui";
export default function University({ history = false }: { history?: boolean }) {
  const grants = useResource<{ grants: Grant[] }>(
    "/grants?status=active",
    10000,
  );
  const verifications = useResource<{ verifications: Verification[] }>(
    "/verifications",
    15000,
  );
  const [selected, setSelected] = useState<Grant | null>(null);
  const [historical, setHistorical] = useState<Verification | null>(null);
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">UNIVERSITY WORKSPACE</span>
          <h1>{history ? "Verification history" : "Verify with confidence"}</h1>
          <p>
            {history
              ? "A record of checks, without storing medical claim values."
              : "Review student-approved claims and verify their authenticity."}
          </p>
        </div>
      </div>
      <div className="privacy-strip">
        <span className="strip-icon">
          <LockKeyhole size={19} />
        </span>
        <div>
          <strong>Only the information you are allowed to see</strong>
          <p>
            Students choose the disclosed claims. Private clinical records
            remain with the clinic and student.
          </p>
        </div>
      </div>
      {history ? (
        <>
          <ErrorNotice error={verifications.error} />
          {verifications.loading ? (
            <Spinner />
          ) : !verifications.data?.verifications.length ? (
            <Empty title="No verifications yet">
              Run a check from Shared credentials to start your verification
              history.
            </Empty>
          ) : (
            <div className="panel">
              {verifications.data.verifications.map((item) => (
                <button
                  key={item.id}
                  className="history-row"
                  onClick={() => setHistorical(item)}
                >
                  <span className="document-icon">
                    <ShieldCheck size={23} />
                  </span>
                  <div className="grow">
                    <strong>Medical credential verification</strong>
                    <p>
                      {date(item.verifiedAt)} · {item.id.slice(0, 8)}
                    </p>
                  </div>
                  <Status value={item.result} />
                  <ArrowRight size={18} />
                </button>
              ))}
            </div>
          )}
        </>
      ) : (
        <>
          <div className="section-heading">
            <h2>Shared credentials</h2>
            <button className="text-link" onClick={grants.refresh}>
              Refresh
            </button>
          </div>
          <ErrorNotice error={grants.error} />
          {grants.loading ? (
            <Spinner />
          ) : !grants.data?.grants.length ? (
            <Empty title="No shared credentials">
              Students can grant your university access from their MedSec
              workspace.
            </Empty>
          ) : (
            <div className="credential-grid">
              {grants.data.grants.map((grant) => (
                <article
                  className="credential-card"
                  key={grant.id}
                  data-grant-id={grant.id}
                >
                  <div className="card-top">
                    <span className="document-icon">
                      <FileCheck2 size={24} />
                    </span>
                    <Status value={grant.status} />
                  </div>
                  <span className="eyebrow">STUDENT-APPROVED ACCESS</span>
                  <h3>{grant.student.displayName}</h3>
                  <p className="muted">Medical fitness certificate</p>
                  <div className="shared-summary">
                    {grant.disclosedClaims.length} disclosed claims · Access
                    until {date(grant.expiresAt)}
                  </div>
                  <button
                    className="button primary full"
                    onClick={() => setSelected(grant)}
                  >
                    Review & verify
                    <ArrowRight size={17} />
                  </button>
                </article>
              ))}
            </div>
          )}
        </>
      )}
      {selected && (
        <Review
          grant={selected}
          close={() => setSelected(null)}
          refresh={() => {
            grants.refresh();
            verifications.refresh();
          }}
        />
      )}
      {historical && (
        <Modal title="Recorded verification" close={() => setHistorical(null)}>
          <div className="notice warning">
            Historical result from {date(historical.verifiedAt)}. Current access
            and credential status may have changed.
          </div>
          <VerificationView verification={historical} />
        </Modal>
      )}
    </>
  );
}
export function Review({
  grant,
  close,
  refresh,
}: {
  grant: Grant;
  close: () => void;
  refresh: () => void;
}) {
  const { user } = useAuth();
  const access = usePresentationAccess(grant, user!.id);
  const { presentation, generation: sequence } = access;
  const [result, setResult] = useState<Verification | null>(null);
  const [modified, setModified] = useState(false);
  const operation = useOperation();
  useEffect(() => {
    if (access.state !== "active") setResult(null);
  }, [access.state]);
  useEffect(() => {
    if (!result) return;
    return scheduleDeadline(Date.now() + 30000, () => setResult(null));
  }, [result]);
  async function verify(tamper: boolean) {
    if (!presentation || access.state !== "active") return;
    setResult(null);
    const current = sequence.current;
    await operation.run(async (signal) => {
      try {
        const data = await request<{ verification: Verification }>(
          "/verifications",
          {
            method: "POST",
            body: {
              presentation: tamper
                ? modifiedPresentation(presentation)
                : presentation,
            },
            signal,
          },
        );
        if (!signal.aborted && current === sequence.current) {
          if (
            data.verification.checks.some(
              (check) =>
                check.name === "ACCESS_GRANT" && check.status === "FAIL",
            )
          ) {
            access.clear("denied");
          }
          setResult(data.verification);
          setModified(tamper);
          refresh();
        }
      } catch (error) {
        if (
          !signal.aborted &&
          error instanceof ApiError &&
          [403, 404].includes(error.status)
        ) {
          access.clear("denied");
          setResult(null);
        }
        if (!(error instanceof ApiError && [403, 404].includes(error.status)))
          access.clear("unavailable");
        throw error;
      }
    });
  }
  return (
    <Modal title="Review medical credential" close={close}>
      {access.state === "denied" ? (
        <div className="notice error" role="alert">
          Access is no longer available. The student may have revoked permission
          or the grant may have expired.
        </div>
      ) : access.state === "checking" ? (
        <Spinner label="Retrieving permitted claims…" />
      ) : access.state === "unavailable" ? (
        <div className="notice warning" role="alert">
          Access could not be reconfirmed. Disclosed information has been
          hidden. Check your connection and retry.
        </div>
      ) : (
        presentation && (
          <>
            <div className="section-heading">
              <h3>{grant.student.displayName}</h3>
              <span className="muted">
                Access until {date(grant.expiresAt)}
              </span>
            </div>
            <span className="eyebrow">DISCLOSED BY THE STUDENT</span>
            <dl className="claim-list">
              {presentation.disclosures.map((disclosure) => (
                <div key={disclosure.name}>
                  <dt>
                    {claimLabels[disclosure.name as ClaimName] ??
                      disclosure.name}
                  </dt>
                  <dd>{displayValue(disclosure.value)}</dd>
                </div>
              ))}
            </dl>
            <div className="notice">
              <LockKeyhole size={17} />
              Private clinical notes and undisclosed claim values are excluded
              from this presentation.
            </div>
            <div className="review-actions">
              <button
                className="button primary"
                disabled={operation.busy}
                onClick={() => void verify(false)}
              >
                <ShieldCheck size={18} />
                {operation.busy ? "Checking…" : "Verify credential"}
              </button>
              <button
                className="button secondary"
                disabled={operation.busy}
                onClick={() => void verify(true)}
              >
                <FlaskConical size={18} />
                Test modified credential
              </button>
            </div>
            <p className="microcopy">
              The educational test changes the fitness claim in a local copy and
              sends it to the real verification API.
            </p>
          </>
        )
      )}
      <ErrorNotice error={access.error} />
      {access.state === "unavailable" && (
        <button className="text-link" onClick={access.refresh}>
          Retry loading
        </button>
      )}
      <ErrorNotice error={operation.error} />
      {result &&
        (access.state === "active" ||
          result.checks.some(
            (check) => check.name === "ACCESS_GRANT" && check.status === "FAIL",
          )) && (
          <>
            {modified && (
              <div className="demo-label">
                <FlaskConical size={16} /> EDUCATIONAL TEST · MODIFIED COPY
              </div>
            )}
            <p className="microcopy">
              This result reflects the last check and clears after 30 seconds.
              Verify again to check current status.
            </p>
            <VerificationView verification={result} />
          </>
        )}
    </Modal>
  );
}
