import { hexEquals } from "../crypto/hashing.js";
import { run, type DB } from "../db/database.js";
import { AppError, conflict } from "../errors.js";
import type { AppDeps, AuthUser } from "../types.js";
import { audit } from "./audit.js";
import {
  BlockchainServiceError,
  BlockchainUnavailableError,
  type AnchorStatusResult,
} from "./blockchain-client.js";
import {
  getBlockchainRow,
  getCredentialForViewer,
  serializeAnchor,
  type BlockchainRow,
  type CredentialRow,
} from "./credentials.js";

/**
 * Zcash anchoring of credential commitments (docs/api.md §4.4, §5).
 * Only the 64-hex commitment ever leaves the backend.
 */

/** A just-broadcast transaction may not be visible to the service yet. */
const NOT_FOUND_GRACE_MS = 10 * 60 * 1000;

export type AnchorCheckStatus = "PASS" | "FAIL" | "UNAVAILABLE" | "SIMULATED";

export interface OnChainEvaluation {
  check: AnchorCheckStatus;
  detail: string;
  /** New value for blockchain_records.status */
  recordStatus: BlockchainRow["status"];
  errorCode: string | null;
}

/**
 * Single source of truth for interpreting the blockchain service's answer.
 * Used both when refreshing anchor status and during verification, so the rules are identical.
 *
 * expectedCommitment must be computed by the backend (never taken from the service).
 */
export function evaluateOnChain(
  record: BlockchainRow,
  result: AnchorStatusResult,
  expectedCommitment: string,
  now: Date,
): OnChainEvaluation {
  if (result.txid !== record.txid) {
    return {
      check: "FAIL",
      detail: "Blockchain service answered for a different transaction",
      recordStatus: "failed",
      errorCode: "TXID_MISMATCH",
    };
  }
  if (result.mode !== record.mode) {
    return {
      check: "FAIL",
      detail: `Blockchain service mode (${result.mode}) differs from the mode used at anchoring (${record.mode})`,
      recordStatus: "failed",
      errorCode: "MODE_MISMATCH",
    };
  }
  if (result.status === "not_found") {
    const withinGrace = now.getTime() - new Date(record.requested_at).getTime() < NOT_FOUND_GRACE_MS;
    return withinGrace
      ? { check: "UNAVAILABLE", detail: "Transaction not visible yet", recordStatus: "submitted", errorCode: null }
      : { check: "FAIL", detail: "Anchor transaction not found", recordStatus: "failed", errorCode: "TX_NOT_FOUND" };
  }
  if (result.commitment !== null && !hexEquals(result.commitment, expectedCommitment)) {
    return {
      check: "FAIL",
      detail: "On-chain commitment does not match the credential",
      recordStatus: "failed",
      errorCode: "COMMITMENT_MISMATCH",
    };
  }
  if (result.status === "pending" || (result.confirmations ?? 0) < 1) {
    return {
      check: "UNAVAILABLE",
      detail: "Anchor transaction is not confirmed yet",
      recordStatus: "submitted",
      errorCode: null,
    };
  }
  if (result.commitment === null) {
    return {
      check: "FAIL",
      detail: "Confirmed transaction carries no readable MedSec commitment",
      recordStatus: "failed",
      errorCode: "MEMO_UNREADABLE",
    };
  }
  if (result.mode === "simulation") {
    // Never presented as real blockchain verification (docs/api.md §2.5).
    return {
      check: "SIMULATED",
      detail: "Commitment matches a SIMULATED anchor — not recorded on Zcash",
      recordStatus: "confirmed",
      errorCode: null,
    };
  }
  return {
    check: "PASS",
    detail: `Commitment found in Zcash ${result.network} transaction, ${result.confirmations} confirmation(s)`,
    recordStatus: "confirmed",
    errorCode: null,
  };
}

export function saveEvaluation(db: DB, record: BlockchainRow, result: AnchorStatusResult, ev: OnChainEvaluation, now: Date) {
  run(
    db,
    `UPDATE blockchain_records
        SET status = $status, confirmations = $conf, block_height = $height, block_time = $time,
            explorer_url = COALESCE($explorer, explorer_url), error_code = $err, last_checked_at = $now
      WHERE credential_id = $id AND txid = $txid`,
    {
      txid: record.txid,
      status: ev.recordStatus,
      conf: result.confirmations ?? null,
      height: result.blockHeight ?? null,
      time: result.blockTime ?? null,
      explorer: result.explorerUrl ?? null,
      err: ev.errorCode,
      now: now.toISOString(),
      id: record.credential_id,
    },
  );
}

/**
 * Credentials with an anchor request currently in flight. The "already anchored" check and
 * the DB write are separated by a network call, so without this lock two concurrent requests
 * could both broadcast a transaction (real fees on Zcash). Single process → in-memory set suffices.
 */
const anchorsInFlight = new Set<string>();

function toAppError(err: unknown): AppError {
  if (err instanceof BlockchainUnavailableError) {
    return new AppError("BLOCKCHAIN_UNAVAILABLE", "Blockchain service is unavailable. Nothing was recorded by MedSec.");
  }
  if (err instanceof BlockchainServiceError) {
    return new AppError("BLOCKCHAIN_ERROR", "Blockchain service returned an error. Nothing was recorded by MedSec.");
  }
  return err instanceof AppError ? err : new AppError("INTERNAL_ERROR", "An unexpected error occurred.");
}

/** POST /api/credentials/:id/anchor — clinic of the issuing organization. */
export async function requestAnchor(deps: AppDeps, user: AuthUser, credentialId: string) {
  const { db } = deps;
  const cred = getCredentialForViewer(db, credentialId, user);
  if (cred.revoked_at) throw conflict("A revoked credential cannot be anchored.");
  const existing = getBlockchainRow(db, cred.id);
  if (existing && existing.status !== "failed") throw conflict(`Credential is already anchored (${existing.status}).`);
  if (anchorsInFlight.has(cred.id)) throw conflict("An anchor request for this credential is already in progress.");
  anchorsInFlight.add(cred.id);
  try {
    return await submitAnchor(deps, user, cred);
  } finally {
    anchorsInFlight.delete(cred.id);
  }
}

async function submitAnchor(deps: AppDeps, user: AuthUser, cred: CredentialRow) {
  const { db, clock, blockchain } = deps;

  const auditBase = {
    actor: user,
    action: "ANCHOR_REQUESTED" as const,
    targetType: "credential" as const,
    targetId: cred.id,
    subjectStudentId: cred.student_id,
    issuerOrgId: cred.issuer_org_id,
  };

  let submitted;
  try {
    submitted = await blockchain.anchor(cred.commitment); // ONLY the commitment is sent
  } catch (err) {
    audit(db, clock, { ...auditBase, outcome: "FAILURE" });
    if (err instanceof BlockchainUnavailableError && err.reason === "timeout") {
      // Ambiguous outcome: the service may have broadcast the transaction before the timeout.
      // MedSec records nothing and never retries automatically; the operator must check first.
      throw new AppError(
        "BLOCKCHAIN_UNAVAILABLE",
        "Blockchain service did not answer in time. The transaction may still have been broadcast — " +
          "check the blockchain service before retrying.",
      );
    }
    throw toAppError(err);
  }

  const now = clock().toISOString();
  run(
    db,
    `INSERT INTO blockchain_records (credential_id, commitment, status, mode, network, txid, confirmations,
                                     explorer_url, error_code, requested_at, last_checked_at)
     VALUES ($id, $commitment, 'submitted', $mode, $network, $txid, 0, $explorer, NULL, $now, NULL)
     ON CONFLICT(credential_id) DO UPDATE SET
       commitment = excluded.commitment, status = 'submitted', mode = excluded.mode, network = excluded.network,
       txid = excluded.txid, confirmations = 0, block_height = NULL, block_time = NULL,
       explorer_url = excluded.explorer_url, error_code = NULL, requested_at = excluded.requested_at,
       last_checked_at = NULL`,
    {
      id: cred.id,
      commitment: cred.commitment,
      mode: submitted.mode,
      network: submitted.network,
      txid: submitted.txid,
      explorer: submitted.explorerUrl ?? null,
      now,
    },
  );
  audit(db, clock, { ...auditBase, outcome: "SUCCESS" });
  return serializeAnchor(getBlockchainRow(db, cred.id));
}

/** GET /api/credentials/:id/anchor — refresh status from the blockchain service. */
export async function getAnchorStatus(deps: AppDeps, user: AuthUser, credentialId: string) {
  const { db, clock, blockchain } = deps;
  const cred = getCredentialForViewer(db, credentialId, user);
  const record = getBlockchainRow(db, cred.id);
  if (!record || !record.txid) return serializeAnchor(record);

  let result: AnchorStatusResult;
  try {
    result = await blockchain.getAnchor(record.txid);
  } catch (err) {
    throw toAppError(err);
  }
  const now = clock();
  const ev = evaluateOnChain(record, result, cred.commitment, now);
  saveEvaluation(db, record, result, ev, now);
  audit(db, clock, {
    actor: user,
    action: "ANCHOR_STATUS_CHECKED",
    outcome: ev.check === "FAIL" ? "FAILURE" : "SUCCESS",
    targetType: "credential",
    targetId: cred.id,
    subjectStudentId: cred.student_id,
    issuerOrgId: cred.issuer_org_id,
  });
  return serializeAnchor(getBlockchainRow(db, cred.id));
}
