import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, request } from "./api";
import type { Grant, Presentation, User } from "./types";

export const ACCESS_POLL_MS = 5000;
export const ACCESS_FRESHNESS_MS = 15000;
export const MAX_TIMER_MS = 2147483647;
export type AccessState = "checking" | "active" | "unavailable" | "denied";

/** Rearm long deadlines without mistaking the browser's timer limit for expiry. */
export function scheduleDeadline(deadline: number, callback: () => void) {
  let timer: ReturnType<typeof setTimeout>;
  let cancelled = false;
  function arm() {
    if (cancelled) return;
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      callback();
      return;
    }
    timer = setTimeout(arm, Math.min(remaining, MAX_TIMER_MS));
  }
  arm();
  return () => {
    cancelled = true;
    clearTimeout(timer);
  };
}

export function usePresentationAccess(grant: Grant, userId: string) {
  const [presentation, setPresentation] = useState<Presentation | null>(null);
  const [state, setState] = useState<AccessState>("checking");
  const [error, setError] = useState<unknown>(null);
  const [revision, setRevision] = useState(0);
  const generation = useRef(0);
  const terminalState = useRef(false);
  const refresh = useCallback(() => setRevision((value) => value + 1), []);
  const clear = useCallback((next: AccessState) => {
    generation.current++;
    terminalState.current = next === "denied";
    setPresentation(null);
    setState(next);
  }, []);

  useEffect(() => {
    const owner = new AbortController();
    let inFlight: AbortController | null = null;
    let poll: ReturnType<typeof setTimeout>;
    let freshness: ReturnType<typeof setTimeout>;
    let stopExpiry = () => {};
    let loadedVersion = -1;
    clear("checking");
    setError(null);
    function suspend(next: AccessState, failure?: unknown) {
      if (terminalState.current && next !== "denied") return;
      loadedVersion = -1;
      clearTimeout(freshness);
      clear(next);
      inFlight?.abort();
      if (failure) setError(failure);
      if (next === "denied") {
        clearTimeout(poll);
      }
    }
    function expireAt(value: string) {
      stopExpiry();
      stopExpiry = scheduleDeadline(new Date(value).getTime(), () =>
        suspend("denied"),
      );
    }
    expireAt(grant.expiresAt);
    async function check() {
      if (owner.signal.aborted || terminalState.current) return;
      if (!navigator.onLine) {
        suspend("unavailable");
        return;
      }
      inFlight?.abort();
      const current = new AbortController();
      inFlight = current;
      const signal = AbortSignal.any([owner.signal, current.signal]);
      const version = generation.current;
      try {
        const [session, data] = await Promise.all([
          request<{ user: User }>("/auth/me", { signal, timeoutMs: 8000 }),
          request<{ grants: Grant[] }>("/grants?status=active", {
            signal,
            timeoutMs: 8000,
          }),
        ]);
        if (signal.aborted || version !== generation.current) return;
        if (session.user.id !== userId) {
          suspend("unavailable");
          window.dispatchEvent(new Event("medsec:session-expired"));
          return;
        }
        const active = data.grants.find((item) => item.id === grant.id);
        if (!active || Date.parse(active.expiresAt) <= Date.now()) {
          suspend("denied");
          return;
        }
        expireAt(active.expiresAt);
        if (loadedVersion !== version) {
          const response = await request<{ presentation: Presentation }>(
            `/grants/${grant.id}/presentation`,
            { signal, timeoutMs: 8000 },
          );
          if (signal.aborted || version !== generation.current) return;
          setPresentation(response.presentation);
          loadedVersion = version;
        }
        setState("active");
        setError(null);
        clearTimeout(freshness);
        freshness = setTimeout(
          () => suspend("unavailable"),
          ACCESS_FRESHNESS_MS,
        );
      } catch (failure) {
        if (signal.aborted || owner.signal.aborted) return;
        const denied =
          failure instanceof ApiError && [403, 404].includes(failure.status);
        suspend(denied ? "denied" : "unavailable", failure);
      } finally {
        if (
          !owner.signal.aborted &&
          !terminalState.current &&
          inFlight === current
        )
          poll = setTimeout(check, ACCESS_POLL_MS);
      }
    }
    const offline = () => suspend("unavailable");
    const resume = () => {
      if (!terminalState.current) {
        suspend("unavailable");
        clearTimeout(poll);
        void check();
      }
    };
    const visible = () => {
      if (document.visibilityState === "visible") resume();
    };
    window.addEventListener("offline", offline);
    window.addEventListener("online", resume);
    window.addEventListener("pageshow", resume);
    window.addEventListener("focus", resume);
    document.addEventListener("visibilitychange", visible);
    void check();
    return () => {
      owner.abort();
      inFlight?.abort();
      generation.current++;
      clearTimeout(poll);
      clearTimeout(freshness);
      stopExpiry();
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", resume);
      window.removeEventListener("pageshow", resume);
      window.removeEventListener("focus", resume);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [grant.id, grant.expiresAt, userId, revision, clear]);

  return { presentation, state, error, generation, refresh, clear };
}
