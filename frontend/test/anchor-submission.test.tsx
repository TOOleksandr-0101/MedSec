import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApiError, request } from "../src/api";
import { useAnchorSubmission } from "../src/anchorSubmission";
import type { Anchor } from "../src/types";
vi.mock("../src/api", async (original) => ({
  ...(await original<typeof import("../src/api")>()),
  request: vi.fn(),
}));
const submitted = {
  status: "submitted",
  mode: "simulation",
  txid: "synthetic-tx",
} as Anchor;
beforeEach(() => {
  sessionStorage.clear();
  vi.clearAllMocks();
});
afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.useRealTimers();
});
it("waits for a 60-second registration and passes an appropriate transport timeout", async () => {
  vi.useFakeTimers();
  vi.mocked(request).mockImplementation(
    () =>
      new Promise((resolve) =>
        setTimeout(() => resolve({ blockchain: submitted } as never), 60000),
      ),
  );
  const onAnchor = vi.fn();
  const { result } = renderHook(() =>
    useAnchorSubmission("credential", onAnchor),
  );
  let operation: Promise<void>;
  act(() => {
    operation = result.current.submit(new AbortController().signal);
  });
  expect(result.current.submitting).toBe(true);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(59000);
  });
  expect(onAnchor).not.toHaveBeenCalled();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
    await operation;
  });
  expect(onAnchor).toHaveBeenCalledWith(submitted);
  expect(vi.mocked(request).mock.calls[0][1]?.timeoutMs).toBe(75000);
});
it("blocks repeated and remounted submission after an ambiguous backend timeout", async () => {
  vi.mocked(request).mockRejectedValue(
    new ApiError(
      503,
      "BLOCKCHAIN_UNAVAILABLE",
      "The transaction may still have been broadcast",
    ),
  );
  const { result, unmount } = renderHook(() =>
    useAnchorSubmission("credential", vi.fn()),
  );
  await act(async () => {
    await expect(
      result.current.submit(new AbortController().signal),
    ).rejects.toThrow();
  });
  await act(async () => {
    await result.current.submit(new AbortController().signal);
  });
  expect(request).toHaveBeenCalledTimes(1);
  unmount();
  const reopened = renderHook(() => useAnchorSubmission("credential", vi.fn()));
  expect(reopened.result.current.unresolved).toBe(true);
  await act(async () => {
    await reopened.result.current.submit(new AbortController().signal);
  });
  expect(request).toHaveBeenCalledTimes(1);
});
it("keeps an unknown outcome blocked when a read finds no MedSec transaction", async () => {
  sessionStorage.setItem("medsec:anchor-submission:credential", "unresolved");
  vi.mocked(request).mockResolvedValue({
    blockchain: { status: "not_registered", txid: null },
  });
  const { result } = renderHook(() =>
    useAnchorSubmission("credential", vi.fn()),
  );
  await act(async () => {
    await result.current.reconcile(new AbortController().signal);
  });
  expect(result.current.unresolved).toBe(true);
});
it("reconciles a known transaction and does not resubmit it", async () => {
  sessionStorage.setItem("medsec:anchor-submission:credential", "unresolved");
  vi.mocked(request).mockResolvedValue({ blockchain: submitted });
  const onAnchor = vi.fn();
  const { result } = renderHook(() =>
    useAnchorSubmission("credential", onAnchor),
  );
  await act(async () => {
    await result.current.reconcile(new AbortController().signal);
  });
  expect(result.current.unresolved).toBe(false);
  expect(onAnchor).toHaveBeenCalledWith(submitted);
  expect(vi.mocked(request).mock.calls[0][1]?.method).toBeUndefined();
});
it("keeps a network failure locked and clears a definitive validation rejection", async () => {
  vi.mocked(request).mockRejectedValueOnce(new TypeError("Failed to fetch"));
  const first = renderHook(() => useAnchorSubmission("one", vi.fn()));
  await act(async () => {
    await expect(
      first.result.current.submit(new AbortController().signal),
    ).rejects.toThrow();
  });
  expect(first.result.current.unresolved).toBe(true);
  vi.mocked(request).mockRejectedValueOnce(
    new ApiError(400, "VALIDATION_ERROR", "Bad request"),
  );
  const second = renderHook(() => useAnchorSubmission("two", vi.fn()));
  await act(async () => {
    await expect(
      second.result.current.submit(new AbortController().signal),
    ).rejects.toThrow();
  });
  expect(second.result.current.unresolved).toBe(false);
});

it("operator recovery unlocks a later explicit submission without broadcasting automatically", () => {
  sessionStorage.setItem("medsec:anchor-submission:credential", "unresolved");
  const { result } = renderHook(() =>
    useAnchorSubmission("credential", vi.fn()),
  );
  act(() => result.current.releaseAfterOperatorCheck());
  expect(result.current.unresolved).toBe(false);
  expect(request).not.toHaveBeenCalled();
});
