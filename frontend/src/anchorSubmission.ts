import { useState } from "react";
import { ApiError, request } from "./api";
import type { Anchor } from "./types";

const key = (id: string) => `medsec:anchor-submission:${id}`;
// This tab-scoped marker contains only a credential UUID and an operation state.
// It survives reloads so an unknown broadcast outcome cannot become an easy retry.
function readMarker(id: string) {
  try {
    return sessionStorage.getItem(key(id)) === "unresolved";
  } catch {
    return true;
  }
}
export function useAnchorSubmission(
  id: string,
  onAnchor: (anchor: Anchor) => void,
) {
  const [unresolved, setUnresolved] = useState(() => readMarker(id));
  const [submitting, setSubmitting] = useState(false);
  function mark(value: boolean) {
    if (value) sessionStorage.setItem(key(id), "unresolved");
    else sessionStorage.removeItem(key(id));
    setUnresolved(value);
  }
  async function reconcile(signal: AbortSignal) {
    const response = await request<{ blockchain: Anchor }>(
      `/credentials/${id}/anchor`,
      { signal },
    );
    if (signal.aborted) return;
    onAnchor(response.blockchain);
    if (
      response.blockchain.txid &&
      ["submitted", "confirmed", "failed"].includes(response.blockchain.status)
    )
      mark(false);
  }
  async function submit(signal: AbortSignal) {
    if (readMarker(id)) {
      setUnresolved(true);
      return;
    }
    mark(true);
    setSubmitting(true);
    try {
      const response = await request<{ blockchain: Anchor }>(
        `/credentials/${id}/anchor`,
        { method: "POST", signal, timeoutMs: 75000 },
      );
      if (signal.aborted) return;
      onAnchor(response.blockchain);
      mark(false);
    } catch (error) {
      // A definitive request rejection precedes any broadcast. Server/network errors
      // remain unresolved until the service or wallet operator checks the outcome.
      if (
        error instanceof ApiError &&
        [400, 401, 403, 404, 415].includes(error.status)
      )
        mark(false);
      throw error;
    } finally {
      if (!signal.aborted) setSubmitting(false);
    }
  }
  return {
    unresolved,
    submitting,
    submit,
    reconcile,
    releaseAfterOperatorCheck: () => mark(false),
  };
}
