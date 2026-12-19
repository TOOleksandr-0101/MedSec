/**
 * Seven-step MedSec demo against a RUNNING backend (npm run dev) — docs/api.md §8.
 *
 *   npm run demo
 *
 * Uses the synthetic demo accounts. Whether step 2 is real Zcash or a simulation depends
 * entirely on the blockchain service the backend is connected to; the script prints the
 * mode reported by that service and never hides it.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const envFile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const BASE = process.env.DEMO_API_URL ?? "http://localhost:3001/api";
/** Bounded confirmation polling (testnet block target ≈ 75 s, but real intervals vary widely). */
const CONFIRM_TIMEOUT_S = Number(process.env.DEMO_CONFIRM_TIMEOUT_S ?? 600);
const POLL_INTERVAL_S = Number(process.env.DEMO_POLL_INTERVAL_S ?? 10);
/**
 * Optional: a credential issued and anchored EARLIER (e.g. before recording). Steps 1–2 still run
 * live on a new credential; steps 3–7 use this one so the video does not depend on block timing.
 * The script states clearly that this credential's transaction was not broadcast during this run.
 */
const REUSE_CREDENTIAL_ID = process.env.DEMO_CREDENTIAL_ID;
const ORIGIN = (process.env.ALLOWED_ORIGINS ?? "http://localhost:5173").split(",")[0]!.trim();
const PASSWORD = process.env.SEED_DEMO_PASSWORD;
if (!PASSWORD) throw new Error("SEED_DEMO_PASSWORD not set in backend/.env");

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any

class Client {
  private cookie = "";
  constructor(readonly label: string) {}

  async call(method: "GET" | "POST", url: string, body?: unknown): Promise<{ status: number; json: Json }> {
    const res = await fetch(BASE + url, {
      method,
      headers: {
        ...(method === "POST" ? { "Content-Type": "application/json", Origin: ORIGIN } : {}),
        ...(this.cookie ? { Cookie: this.cookie } : {}),
      },
      body: method === "POST" ? JSON.stringify(body ?? {}) : undefined,
    });
    const set = res.headers.get("set-cookie");
    if (set) this.cookie = set.split(";")[0]!;
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : null };
  }

  async login(email: string) {
    const r = await this.call("POST", "/auth/login", { email, password: PASSWORD });
    if (r.status !== 200) throw new Error(`${this.label} login failed: ${JSON.stringify(r.json)}`);
  }
}

const step = (n: number, title: string) => console.log(`\n\x1b[1m[${n}/7] ${title}\x1b[0m`);
const show = (v: Json) =>
  console.log(
    `  result: \x1b[1m${v.result}\x1b[0m\n` +
      v.checks.map((c: Json) => `    ${c.status.padEnd(11)} ${c.name.padEnd(21)} ${c.detail}`).join("\n"),
  );
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const health = (await new Client("anon").call("GET", "/health")).json.data;
  console.log(`Backend: ${BASE}`);
  console.log(
    health.blockchain.reachable
      ? `Blockchain service: reachable, mode = ${health.blockchain.mode}${health.blockchain.mode === "simulation" ? "  ⚠️ SIMULATION — NOT ZCASH" : ""}`
      : "Blockchain service: UNREACHABLE — blockchain checks will be UNAVAILABLE",
  );

  const clinic = new Client("clinic");
  const student = new Client("student");
  const uni = new Client("university");
  await clinic.login("clinic@medsec.demo");
  await student.login("student@medsec.demo");
  await uni.login("university@medsec.demo");

  step(1, "Clinic issues a signed credential (synthetic data)");
  const expiresAt = new Date(Date.now() + 365 * 24 * 3600 * 1000).toISOString();
  const issued = await clinic.call("POST", "/credentials", {
    studentEmail: "student@medsec.demo",
    type: "MEDICAL_FITNESS_CERTIFICATE",
    expiresAt,
    claims: {
      holderName: "Aigerim Demo",
      dateOfBirth: "2007-03-14",
      fitForStudy: true,
      vaccinationsUpToDate: true,
      physicalActivityGroup: "special",
    },
    privateData: {
      diagnosisCodes: ["J45.0"],
      clinicalNotes: "Synthetic record: mild intermittent asthma, controlled.",
      examiningPhysician: "Dr. Demo Physician",
    },
  });
  const cred = issued.json.data.credential;
  console.log(`  credential ${cred.id}\n  Ed25519 keyId ${cred.signature.keyId}\n  commitment   ${cred.commitment}`);

  step(2, "Register the credential commitment on the blockchain service");
  const t0 = Date.now();
  const anchor = await clinic.call("POST", `/credentials/${cred.id}/anchor`);
  const submitMs = Date.now() - t0;
  if (anchor.status !== 202) {
    // Never retried automatically: after a timeout the transaction may already have been broadcast.
    console.log(`  anchoring failed after ${submitMs} ms: HTTP ${anchor.status} ${anchor.json.error.code} — ${anchor.json.error.message}`);
    console.log("  Not retrying automatically. Verification of this credential cannot be VALID.");
  } else {
    let bc = anchor.json.data.blockchain;
    console.log(`  submitted in ${submitMs} ms (measured): txid ${bc.txid} (mode ${bc.mode}, network ${bc.network})`);
    const deadline = Date.now() + CONFIRM_TIMEOUT_S * 1000;
    while (bc.status === "submitted" && Date.now() < deadline) {
      await sleep(POLL_INTERVAL_S * 1000);
      const r = await clinic.call("GET", `/credentials/${cred.id}/anchor`);
      if (r.status !== 200) {
        console.log(`  status check failed: HTTP ${r.status} ${r.json.error.code} — will retry until the deadline`);
        continue;
      }
      bc = r.json.data.blockchain;
      const elapsed = Math.round((Date.now() - t0) / 1000);
      console.log(`  [${elapsed}s] status: ${bc.status}, confirmations: ${bc.confirmations ?? 0}`);
    }
    if (bc.status === "submitted") {
      console.log(`  NOT confirmed within ${CONFIRM_TIMEOUT_S} s. Verification will be INDETERMINATE until it is.`);
    } else {
      console.log(`  anchor status: ${bc.status} after ${Math.round((Date.now() - t0) / 1000)} s${bc.explorerUrl ? `  ${bc.explorerUrl}` : ""}`);
    }
  }

  // Credential used for steps 3–7.
  let demoCred = cred;
  if (REUSE_CREDENTIAL_ID) {
    const r = await clinic.call("GET", `/credentials/${REUSE_CREDENTIAL_ID}/anchor`);
    if (r.status !== 200) throw new Error(`DEMO_CREDENTIAL_ID not accessible: HTTP ${r.status}`);
    const bc = r.json.data.blockchain;
    demoCred = (await clinic.call("GET", `/credentials/${REUSE_CREDENTIAL_ID}`)).json.data.credential;
    console.log("\n  ── Steps 3–7 use a PREVIOUSLY anchored credential ──");
    console.log(`  credential ${demoCred.id}, issued ${demoCred.issuedAt}`);
    console.log(`  anchor txid ${bc.txid} requested ${bc.requestedAt} — NOT broadcast during this run`);
    console.log(`  current anchor status: ${bc.status}, confirmations ${bc.confirmations ?? 0}, mode ${bc.mode}`);
  }

  step(3, "Student grants access to Demo Technical University (holderName + fitForStudy only)");
  const unis = (await student.call("GET", "/organizations?type=university")).json.data.organizations;
  const target = unis.find((o: Json) => o.name === "Demo Technical University");
  const grantBody = {
    credentialId: demoCred.id,
    universityId: target.id,
    disclosedClaims: ["holderName", "fitForStudy"],
    durationDays: 7,
  };
  let g = await student.call("POST", "/grants", grantBody);
  if (g.status === 409) {
    // Left over from an interrupted earlier run: revoke the stale grant explicitly, then grant again.
    const stale = (await student.call("GET", "/grants?status=active")).json.data.grants.find(
      (x: Json) => x.credentialId === demoCred.id && x.university.id === target.id,
    );
    if (stale) {
      console.log(`  revoking stale active grant ${stale.id} from an earlier run`);
      await student.call("POST", `/grants/${stale.id}/revoke`);
      g = await student.call("POST", "/grants", grantBody);
    }
  }
  if (g.status !== 201) throw new Error(`grant failed: HTTP ${g.status} ${JSON.stringify(g.json.error)}`);
  const grant = g.json.data.grant;
  console.log(`  grant ${grant.id} → ${grant.university.name}, until ${grant.expiresAt}`);

  step(4, "University fetches the presentation and verifies it");
  const presentation = (await uni.call("GET", `/grants/${grant.id}/presentation`)).json.data.presentation;
  const v1 = (await uni.call("POST", "/verifications", { presentation })).json.data.verification;
  show(v1);
  console.log(`  verified claims: ${JSON.stringify(v1.verifiedClaims)}`);

  step(5, "Private medical information stays hidden");
  console.log(`  disclosed claims in presentation: ${presentation.disclosures.map((d: Json) => d.name).join(", ")}`);
  const leak = JSON.stringify(presentation);
  console.log(`  contains diagnosis/notes/dateOfBirth? ${/J45|asthma|2007-03-14|Physician/.test(leak) ? "YES ❌" : "no ✅"}`);
  const priv = await uni.call("GET", `/credentials/${demoCred.id}/private`);
  console.log(`  university requests private data → HTTP ${priv.status} ${priv.json.error.code}`);

  step(6, "Altered credential is rejected (fitForStudy: true → false)");
  const tampered = structuredClone(presentation);
  tampered.disclosures.find((d: Json) => d.name === "fitForStudy").value = false;
  show((await uni.call("POST", "/verifications", { presentation: tampered })).json.data.verification);

  console.log("\n  Unauthorized university (Other Demo University) tries the same grant:");
  const other = new Client("university2");
  await other.login("university2@medsec.demo");
  const op = await other.call("GET", `/grants/${grant.id}/presentation`);
  console.log(`  fetch presentation → HTTP ${op.status} ${op.json.error.code}`);
  const ov = (await other.call("POST", "/verifications", { presentation })).json.data.verification;
  console.log(`  verify copied presentation → ${ov.result} (${ov.checks[0].name}: ${ov.checks[0].status})`);

  step(7, "Student revokes access");
  await student.call("POST", `/grants/${grant.id}/revoke`);
  const again = await uni.call("GET", `/grants/${grant.id}/presentation`);
  console.log(`  university fetches presentation → HTTP ${again.status} (${again.json.error.message})`);
  show((await uni.call("POST", "/verifications", { presentation })).json.data.verification);

  const history = (await student.call("GET", "/audit-logs?limit=8")).json.data.events;
  console.log("\nStudent's access history (latest first):");
  for (const e of history) {
    console.log(`  ${e.timestamp}  ${e.action.padEnd(22)} ${e.outcome.padEnd(8)} ${e.actor?.organizationName ?? e.actor?.role ?? ""}`);
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
