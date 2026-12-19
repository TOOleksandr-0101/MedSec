import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowRight,
  FileCheck2,
  LockKeyhole,
  Plus,
  ShieldCheck,
} from "lucide-react";
import { request } from "../api";
import { useAuth } from "../auth";
import { useOperation, useResource } from "../hooks";
import {
  claimLabels,
  claimNames,
  displayValue,
  type Anchor,
  type Credential,
  type PrivateData,
} from "../types";
import {
  AnchorDetails,
  Badge,
  date,
  Empty,
  ErrorNotice,
  Field,
  FormAction,
  Modal,
  Spinner,
  Status,
} from "../components/ui";
import { ShareForm } from "./Sharing";
import { useAnchorSubmission } from "../anchorSubmission";
export default function Credentials() {
  const { user } = useAuth();
  const clinic = user?.role === "clinic";
  const resource = useResource<{ credentials: Credential[] }>(
    "/credentials",
    15000,
  );
  const [issue, setIssue] = useState(false);
  const [selected, setSelected] = useState<Credential | null>(null);
  const [sharing, setSharing] = useState<Credential | null>(null);
  const pendingIds = (resource.data?.credentials ?? [])
    .filter(
      (credential) =>
        credential.blockchain.status === "submitted" &&
        credential.id !== selected?.id,
    )
    .map((credential) => credential.id)
    .join(",");
  const [monitorError, setMonitorError] = useState<unknown>(null);
  useEffect(() => {
    if (!pendingIds) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function monitor() {
      const results = await Promise.allSettled(
        pendingIds.split(",").map((id) =>
          request<{ blockchain: Anchor }>(`/credentials/${id}/anchor`, {
            signal: controller.signal,
          }),
        ),
      );
      if (controller.signal.aborted) return;
      const failure = results.find((result) => result.status === "rejected");
      setMonitorError(failure?.status === "rejected" ? failure.reason : null);
      if (
        results.some(
          (result) =>
            result.status === "fulfilled" &&
            result.value.blockchain.status !== "submitted",
        )
      ) {
        resource.refresh();
      }
      timer = setTimeout(monitor, 5000);
    }
    timer = setTimeout(monitor, 5000);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [pendingIds, resource.refresh]);
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">
            {clinic ? "CLINIC WORKSPACE" : "YOUR HEALTH, YOUR CONTROL"}
          </span>
          <h1>{clinic ? "Medical credentials" : "My credentials"}</h1>
          <p>
            {clinic
              ? "Issue and manage medical fitness certificates."
              : "Choose what to share, who sees it, and for how long."}
          </p>
        </div>
        {clinic && (
          <button className="button primary" onClick={() => setIssue(true)}>
            <Plus size={18} />
            Issue credential
          </button>
        )}
      </div>
      <div className="privacy-strip">
        <span className="strip-icon">
          <LockKeyhole size={19} />
        </span>
        <div>
          <strong>
            {clinic
              ? "Medical details stay with the clinic and student"
              : "You stay in control of your medical information"}
          </strong>
          <p>
            Universities receive only the claims you explicitly allow. Clinical
            notes remain private.
          </p>
        </div>
        <ShieldCheck size={27} />
      </div>
      <div className="section-heading">
        <h2>{clinic ? "Issued credentials" : "Your medical documents"}</h2>
        <button className="text-link" onClick={resource.refresh}>
          Refresh
        </button>
      </div>
      <ErrorNotice error={resource.error} />
      <ErrorNotice error={monitorError} />
      {resource.loading ? (
        <Spinner />
      ) : !resource.data?.credentials.length ? (
        <Empty
          title={
            resource.error
              ? "Credentials could not be loaded"
              : "Your next step starts here"
          }
        >
          {clinic
            ? "Issue a synthetic medical fitness certificate to get started."
            : "Credentials issued to your account by a clinic will appear here."}
        </Empty>
      ) : (
        <div className="credential-grid">
          {resource.data.credentials.map((credential) => (
            <article
              className="credential-card"
              key={credential.id}
              data-credential-id={credential.id}
            >
              <div className="card-top">
                <span className="document-icon">
                  <FileCheck2 size={24} />
                </span>
                <Status value={credential.status} />
              </div>
              <span className="eyebrow">MEDICAL FITNESS CERTIFICATE</span>
              <h3>{credential.claims.holderName}</h3>
              <p className="muted">{credential.issuer.name}</p>
              <div className="card-meta">
                <div>
                  <span>Issued</span>
                  <strong>{date(credential.issuedAt)}</strong>
                </div>
                <div>
                  <span>Valid until</span>
                  <strong>{date(credential.expiresAt)}</strong>
                </div>
              </div>
              <div className="card-anchor">
                <ShieldCheck size={15} />
                {credential.blockchain.mode === "simulation"
                  ? "SIMULATED — not on Zcash"
                  : credential.blockchain.status.replaceAll("_", " ")}
              </div>
              <div className="card-bottom">
                <button
                  className="text-link"
                  onClick={() => setSelected(credential)}
                >
                  View credential
                  <ArrowRight size={16} />
                </button>
                {!clinic && credential.status === "active" && (
                  <button
                    className="button secondary small"
                    onClick={() => setSharing(credential)}
                  >
                    Share access
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
      {issue && (
        <IssueForm close={() => setIssue(false)} done={resource.refresh} />
      )}
      {selected && (
        <CredentialDetails
          initial={selected}
          clinic={clinic}
          close={() => setSelected(null)}
          updated={resource.refresh}
        />
      )}
      {sharing && (
        <ShareForm
          credential={sharing}
          close={() => setSharing(null)}
          done={resource.refresh}
        />
      )}
    </>
  );
}
function IssueForm({ close, done }: { close: () => void; done: () => void }) {
  const operation = useOperation();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const text = (name: string) => String(values.get(name) ?? "");
    await operation.run(async (signal) => {
      await request("/credentials", {
        method: "POST",
        signal,
        body: {
          studentEmail: text("studentEmail"),
          type: "MEDICAL_FITNESS_CERTIFICATE",
          expiresAt: new Date(
            `${text("expiresAt")}T23:59:59.000Z`,
          ).toISOString(),
          claims: {
            holderName: text("holderName"),
            dateOfBirth: text("dateOfBirth"),
            fitForStudy: text("fitForStudy") === "true",
            vaccinationsUpToDate: text("vaccinationsUpToDate") === "true",
            physicalActivityGroup: text("physicalActivityGroup"),
          },
          privateData: {
            diagnosisCodes: text("diagnosisCodes")
              .split(",")
              .map((value) => value.trim())
              .filter(Boolean),
            clinicalNotes: text("clinicalNotes"),
            examiningPhysician: text("examiningPhysician"),
          },
        },
      });
      if (!signal.aborted) {
        done();
        close();
      }
    });
  }
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const nextYear = new Date(Date.now() + 365 * 86400000)
    .toISOString()
    .slice(0, 10);
  const maximum = new Date(Date.now() + 729 * 86400000)
    .toISOString()
    .slice(0, 10);
  return (
    <Modal title="Issue a medical credential" close={close}>
      <form onSubmit={submit}>
        <div className="notice">
          Synthetic records only. The clinic signs all claims when this
          credential is issued.
        </div>
        <div className="form-grid">
          <Field label="Student email">
            <input
              type="email"
              name="studentEmail"
              defaultValue="student@medsec.demo"
              required
              maxLength={254}
            />
          </Field>
          <Field label="Full name">
            <input
              name="holderName"
              defaultValue="Aigerim Demo"
              required
              maxLength={120}
            />
          </Field>
          <Field label="Date of birth">
            <input
              name="dateOfBirth"
              type="date"
              defaultValue="2007-03-14"
              required
            />
          </Field>
          <Field label="Valid until">
            <input
              name="expiresAt"
              type="date"
              defaultValue={nextYear}
              min={tomorrow}
              max={maximum}
              required
            />
          </Field>
          <Field label="Fit for study">
            <select name="fitForStudy">
              <option value="true">Yes</option>
              <option value="false">No</option>
            </select>
          </Field>
          <Field label="Vaccinations up to date">
            <select name="vaccinationsUpToDate">
              <option value="true">Yes</option>
              <option value="false">No</option>
            </select>
          </Field>
          <Field label="Physical activity group">
            <select name="physicalActivityGroup">
              <option value="main">Main</option>
              <option value="preparatory">Preparatory</option>
              <option value="special">Special</option>
            </select>
          </Field>
        </div>
        <details
          className="clinical-fields"
          onInvalid={(event) => {
            event.currentTarget.open = true;
          }}
        >
          <summary>
            <LockKeyhole size={17} />
            Private clinical information
          </summary>
          <p className="muted">
            Available only to the issuing clinic and this student.
          </p>
          <div className="form-grid">
            <Field label="Examining physician">
              <input
                name="examiningPhysician"
                defaultValue="Dr. Demo Physician"
                required
                maxLength={120}
              />
            </Field>
            <Field
              label="Diagnosis codes"
              hint="Optional ICD-10 codes, separated by commas. Up to 20."
            >
              <input name="diagnosisCodes" placeholder="e.g. J45.0" />
            </Field>
          </div>
          <Field label="Clinical notes">
            <textarea
              name="clinicalNotes"
              maxLength={4000}
              rows={3}
              placeholder="Synthetic clinical notes"
            />
          </Field>
        </details>
        <ErrorNotice error={operation.error} />
        <div className="form-footer">
          <button type="button" className="button secondary" onClick={close}>
            Cancel
          </button>
          <FormAction busy={operation.busy}>Issue credential</FormAction>
        </div>
      </form>
    </Modal>
  );
}
function CredentialDetails({
  initial,
  clinic,
  close,
  updated,
}: {
  initial: Credential;
  clinic: boolean;
  close: () => void;
  updated: () => void;
}) {
  const [credential, setCredential] = useState(initial);
  const [privateData, setPrivateData] = useState<{
    privateData: PrivateData;
    integrity: string;
  } | null>(null);
  const [pollError, setPollError] = useState<unknown>(null);
  const [reason, setReason] = useState("ISSUED_IN_ERROR");
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const operation = useOperation();
  const submission = useAnchorSubmission(initial.id, (blockchain) => {
    setCredential((current) => ({ ...current, blockchain }));
    updated();
  });
  const [operatorChecked, setOperatorChecked] = useState(false);
  const generation = useRef(0);
  useEffect(() => {
    if (credential.blockchain.status !== "submitted") return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const data = await request<{ blockchain: Anchor }>(
          `/credentials/${initial.id}/anchor`,
          { signal: controller.signal },
        );
        if (!controller.signal.aborted) {
          setCredential((current) => ({
            ...current,
            blockchain: data.blockchain,
          }));
          setPollError(null);
          if (data.blockchain.status !== "submitted") {
            updated();
            return;
          }
        }
      } catch (error) {
        if (!controller.signal.aborted) setPollError(error);
      }
      if (!controller.signal.aborted) timer = setTimeout(poll, 5000);
    }
    timer = setTimeout(poll, 5000);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [credential.blockchain.status, initial.id, updated]);
  return (
    <Modal title="Credential details" close={close}>
      <div className="section-heading">
        <h3>{credential.claims.holderName}</h3>
        <Status value={credential.status} />
      </div>
      <p className="muted">
        {credential.issuer.name} · Valid until {date(credential.expiresAt)}
      </p>
      <dl className="claim-list">
        {claimNames.map((name) => (
          <div key={name}>
            <dt>{claimLabels[name]}</dt>
            <dd>{displayValue(credential.claims[name])}</dd>
          </div>
        ))}
      </dl>
      <details className="technical-details">
        <summary>Signature and commitment</summary>
        <p>
          {credential.signature.algorithm} · Key {credential.signature.keyId}
        </p>
        <code className="hash">{credential.commitment}</code>
        <p className="muted">
          The commitment records existence and integrity at anchoring time.
        </p>
      </details>
      <AnchorDetails anchor={credential.blockchain} />
      <ErrorNotice error={pollError} />
      {clinic && submission.unresolved && (
        <div className="notice warning" role="alert">
          <div>
            <strong>
              {submission.submitting
                ? "Building and broadcasting the transaction…"
                : "Registration outcome needs confirmation"}
            </strong>
            <p>
              {submission.submitting
                ? "This can take up to 60 seconds. Keep this dialog open."
                : "The transaction may have been broadcast. Check the service or wallet before any new submission. An empty MedSec record does not prove that nothing was sent."}
            </p>
            {!submission.submitting && (
              <button
                className="text-link"
                disabled={operation.busy}
                onClick={() => void operation.run(submission.reconcile)}
              >
                Check registration status
              </button>
            )}
            {!submission.submitting && (
              <details className="technical-details">
                <summary>Wallet-owner recovery</summary>
                <p>
                  If a transaction exists, reconcile it with the blockchain
                  service. Enable a new submission only after the wallet owner
                  has checked and confirmed that no transaction was broadcast.
                </p>
                <label className="recovery-confirmation">
                  <input
                    type="checkbox"
                    checked={operatorChecked}
                    onChange={(event) =>
                      setOperatorChecked(event.target.checked)
                    }
                  />
                  The wallet owner checked the service and wallet and confirmed
                  no broadcast.
                </label>
                <button
                  className="button secondary small"
                  disabled={!operatorChecked || operation.busy}
                  onClick={() => {
                    submission.releaseAfterOperatorCheck();
                    setOperatorChecked(false);
                  }}
                >
                  Enable a new submission
                </button>
              </details>
            )}
          </div>
        </div>
      )}
      {clinic &&
        credential.status !== "revoked" &&
        ["not_registered", "failed"].includes(credential.blockchain.status) && (
          <button
            disabled={operation.busy || submission.unresolved}
            className="button primary"
            onClick={() => void operation.run(submission.submit)}
          >
            {submission.submitting
              ? "Registering commitment…"
              : "Register commitment"}
          </button>
        )}
      <div className="private-section">
        <div className="section-heading">
          <span>
            <LockKeyhole size={17} /> Private medical details
          </span>
          <button
            className="text-link"
            disabled={operation.busy}
            onClick={() => {
              generation.current++;
              const current = generation.current;
              if (privateData) {
                setPrivateData(null);
                return;
              }
              void operation.run(async (signal) => {
                const data = await request<{
                  privateData: PrivateData;
                  integrity: string;
                }>(`/credentials/${credential.id}/private`, { signal });
                if (!signal.aborted && generation.current === current)
                  setPrivateData(data);
              });
            }}
          >
            {privateData ? "Hide details" : "View private details"}
          </button>
        </div>
        {privateData && (
          <>
            <Badge tone={privateData.integrity === "PASS" ? "green" : "red"}>
              Integrity {privateData.integrity}
            </Badge>
            <dl className="claim-list">
              <div>
                <dt>Diagnosis codes</dt>
                <dd>
                  {privateData.privateData.diagnosisCodes.join(", ") ||
                    "None recorded"}
                </dd>
              </div>
              <div>
                <dt>Examining physician</dt>
                <dd>{privateData.privateData.examiningPhysician}</dd>
              </div>
              <div>
                <dt>Clinical notes</dt>
                <dd>
                  {privateData.privateData.clinicalNotes || "None recorded"}
                </dd>
              </div>
            </dl>
          </>
        )}
      </div>
      <ErrorNotice error={operation.error} />
      {clinic && credential.status !== "revoked" && (
        <div className="danger-section">
          {!confirmRevoke ? (
            <button
              className="text-link danger"
              onClick={() => setConfirmRevoke(true)}
            >
              Revoke credential
            </button>
          ) : (
            <>
              <p>
                Revocation prevents this credential from passing future MedSec
                verifications.
              </p>
              <Field label="Reason">
                <select
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                >
                  <option value="ISSUED_IN_ERROR">Issued in error</option>
                  <option value="SUPERSEDED">Superseded</option>
                  <option value="STATUS_CHANGED">Status changed</option>
                  <option value="OTHER">Other</option>
                </select>
              </Field>
              <button
                disabled={operation.busy}
                className="button danger-button"
                onClick={() =>
                  void operation.run(async (signal) => {
                    const data = await request<{ credential: Credential }>(
                      `/credentials/${credential.id}/revoke`,
                      { method: "POST", body: { reason }, signal },
                    );
                    if (!signal.aborted) {
                      setCredential(data.credential);
                      updated();
                      setConfirmRevoke(false);
                    }
                  })
                }
              >
                Confirm credential revocation
              </button>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
