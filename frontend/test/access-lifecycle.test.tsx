import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
  fireEvent,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApiError, request } from "../src/api";
import {
  ACCESS_POLL_MS,
  MAX_TIMER_MS,
  scheduleDeadline,
  usePresentationAccess,
} from "../src/usePresentation";
import { Review } from "../src/pages/University";
import type { Grant, Presentation, Verification } from "../src/types";
vi.mock("../src/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/api")>()),
  request: vi.fn(),
}));
vi.mock("../src/auth", () => ({
  useAuth: () => ({ user: { id: "university-user" } }),
}));
const grant = {
  id: "grant",
  expiresAt: "2027-03-19T12:00:00Z",
  student: { displayName: "Synthetic Student" },
} as Grant;
const presentation: Presentation = {
  format: "medsec-presentation-v1",
  grantId: "grant",
  credential: {
    payload: {},
    signature: { algorithm: "Ed25519", keyId: "key", value: "signature" },
  },
  disclosures: [
    { name: "holderName", value: "Private Demo Name", salt: "salt" },
    { name: "fitForStudy", value: true, salt: "salt" },
  ],
};
let available = true;
let active = true;
let identity = "university-user";
let delayedVerification:
  ((data: { verification: Verification }) => void) | null;
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-19T12:00:00Z"));
  available = true;
  active = true;
  identity = "university-user";
  delayedVerification = null;
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
  vi.mocked(request).mockImplementation(async (path) => {
    if (!available) throw new TypeError("Connection unavailable");
    if (path === "/auth/me") return { user: { id: identity } } as never;
    if (path === "/grants?status=active")
      return { grants: active ? [grant] : [] } as never;
    if (path.includes("/presentation")) return { presentation } as never;
    if (path === "/verifications")
      return new Promise((resolve) => {
        delayedVerification = resolve as typeof delayedVerification;
      }) as never;
    throw new Error("Unexpected endpoint " + path);
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});
async function settle() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}
it("hides disclosed values and stale verification when the backend becomes unreachable", async () => {
  const { result } = renderHook(() =>
    usePresentationAccess(grant, "university-user"),
  );
  await settle();
  expect(result.current.presentation).toEqual(presentation);
  available = false;
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ACCESS_POLL_MS);
  });
  expect(result.current.state).toBe("unavailable");
  expect(result.current.presentation).toBeNull();
  available = true;
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ACCESS_POLL_MS);
  });
  expect(result.current.state).toBe("active");
  expect(result.current.presentation).toEqual(presentation);
});
it("distinguishes confirmed revocation from temporary connectivity failure", async () => {
  const { result } = renderHook(() =>
    usePresentationAccess(grant, "university-user"),
  );
  await settle();
  active = false;
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ACCESS_POLL_MS);
  });
  expect(result.current.state).toBe("denied");
  expect(result.current.presentation).toBeNull();
  active = true;
  await act(async () => {
    await vi.advanceTimersByTimeAsync(15000);
  });
  expect(result.current.state).toBe("denied");
});
it("clears information immediately on the browser offline event", async () => {
  const { result } = renderHook(() =>
    usePresentationAccess(grant, "university-user"),
  );
  await settle();
  act(() => window.dispatchEvent(new Event("offline")));
  expect(result.current.presentation).toBeNull();
  expect(result.current.state).toBe("unavailable");
});
it("clears the presentation on expiry while its dialog is open", async () => {
  const soon = {
    ...grant,
    expiresAt: new Date(Date.now() + 2000).toISOString(),
  };
  vi.mocked(request).mockImplementation(
    async (path) =>
      (path === "/auth/me"
        ? { user: { id: identity } }
        : path.includes("/presentation")
          ? { presentation }
          : { grants: [soon] }) as never,
  );
  const { result } = renderHook(() =>
    usePresentationAccess(soon, "university-user"),
  );
  await settle();
  expect(result.current.state).toBe("active");
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
  });
  expect(result.current.state).toBe("denied");
  expect(result.current.presentation).toBeNull();
});
it("does not expire a 90-day grant at the 32-bit timer boundary", async () => {
  const callback = vi.fn();
  const cancel = scheduleDeadline(Date.now() + 90 * 86400000, callback);
  await vi.advanceTimersByTimeAsync(MAX_TIMER_MS);
  expect(callback).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(90 * 86400000 - MAX_TIMER_MS);
  expect(callback).toHaveBeenCalledTimes(1);
  cancel();
});
it("drops late presentation responses after unmount", async () => {
  let resolve: ((value: { presentation: Presentation }) => void) | undefined;
  vi.mocked(request).mockImplementation(async (path) => {
    if (path.includes("/presentation"))
      return new Promise((done) => {
        resolve = done as typeof resolve;
      }) as never;
    return (
      path === "/auth/me" ? { user: { id: identity } } : { grants: [grant] }
    ) as never;
  });
  const { result, unmount } = renderHook(() =>
    usePresentationAccess(grant, "university-user"),
  );
  await settle();
  unmount();
  await act(async () => {
    resolve?.({ presentation });
  });
  expect(result.current.presentation).toBeNull();
});
it("invalidates the presentation when another user owns the browser session", async () => {
  const expired = vi.fn();
  window.addEventListener("medsec:session-expired", expired);
  const { result } = renderHook(() =>
    usePresentationAccess(grant, "university-user"),
  );
  await settle();
  identity = "different-user";
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ACCESS_POLL_MS);
  });
  expect(result.current.presentation).toBeNull();
  expect(expired).toHaveBeenCalled();
  window.removeEventListener("medsec:session-expired", expired);
});
it("ignores verification success arriving after a revocation during the request", async () => {
  render(<Review grant={grant} close={() => {}} refresh={() => {}} />);
  await settle();
  expect(screen.getByText("Private Demo Name")).toBeTruthy();
  fireEvent.click(
    screen.getByRole("button", { name: "Verify credential", exact: true }),
  );
  await settle();
  active = false;
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ACCESS_POLL_MS);
  });
  expect(screen.queryByText("Private Demo Name")).toBeNull();
  await act(async () => {
    delayedVerification?.({
      verification: {
        result: "VALID",
        checks: [],
        verifiedClaims: { holderName: "Private Demo Name" },
      } as unknown as Verification,
    });
  });
  expect(
    screen.queryByRole("heading", { name: "VALID", exact: true }),
  ).toBeNull();
  expect(screen.queryByText("Private Demo Name")).toBeNull();
});
it("hides a stale result before a new verification begins", async () => {
  vi.mocked(request).mockImplementation(async (path) => {
    if (path === "/verifications")
      return {
        verification: {
          result: "INDETERMINATE",
          checks: [],
          verifiedClaims: null,
        },
      } as never;
    return (
      path === "/auth/me"
        ? { user: { id: identity } }
        : path.includes("/presentation")
          ? { presentation }
          : { grants: [grant] }
    ) as never;
  });
  render(<Review grant={grant} close={() => {}} refresh={() => {}} />);
  await settle();
  fireEvent.click(
    screen.getByRole("button", { name: "Verify credential", exact: true }),
  );
  await settle();
  expect(screen.getByRole("heading", { name: "INDETERMINATE" })).toBeTruthy();
  available = false;
  vi.mocked(request).mockImplementation(() => new Promise(() => {}));
  fireEvent.click(
    screen.getByRole("button", { name: "Verify credential", exact: true }),
  );
  expect(screen.queryByRole("heading", { name: "INDETERMINATE" })).toBeNull();
});

it("hides information at the freshness deadline even when a reconfirmation hangs", async () => {
  const { result } = renderHook(() =>
    usePresentationAccess(grant, "university-user"),
  );
  await settle();
  vi.mocked(request).mockImplementation(() => new Promise(() => {}));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(15000);
  });
  expect(result.current.presentation).toBeNull();
  expect(result.current.state).toBe("unavailable");
});

it("renders an unavailable notice instead of private data after connection failure", async () => {
  render(<Review grant={grant} close={() => {}} refresh={() => {}} />);
  await settle();
  expect(screen.getByText("Private Demo Name")).toBeTruthy();
  available = false;
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ACCESS_POLL_MS);
  });
  expect(screen.queryByText("Private Demo Name")).toBeNull();
  expect(screen.getByText(/Access could not be reconfirmed/)).toBeTruthy();
  expect(screen.queryByText(/Access is no longer available/)).toBeNull();
});

it("expires a verification result even while consent remains active", async () => {
  vi.mocked(request).mockImplementation(async (path) => {
    if (path === "/verifications")
      return {
        verification: {
          result: "INDETERMINATE",
          checks: [],
          verifiedClaims: null,
        },
      } as never;
    return (
      path === "/auth/me"
        ? { user: { id: identity } }
        : path.includes("/presentation")
          ? { presentation }
          : { grants: [grant] }
    ) as never;
  });
  render(<Review grant={grant} close={() => {}} refresh={() => {}} />);
  await settle();
  fireEvent.click(
    screen.getByRole("button", { name: "Verify credential", exact: true }),
  );
  await settle();
  expect(screen.getByRole("heading", { name: "INDETERMINATE" })).toBeTruthy();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(30000);
  });
  expect(screen.queryByRole("heading", { name: "INDETERMINATE" })).toBeNull();
  expect(screen.getByText("Private Demo Name")).toBeTruthy();
});

it("reloads the presentation after a verification-only network failure", async () => {
  vi.mocked(request).mockImplementation(async (path) => {
    if (path === "/verifications")
      throw new TypeError("Verification connection lost");
    return (
      path === "/auth/me"
        ? { user: { id: identity } }
        : path.includes("/presentation")
          ? { presentation }
          : { grants: [grant] }
    ) as never;
  });
  render(<Review grant={grant} close={() => {}} refresh={() => {}} />);
  await settle();
  fireEvent.click(
    screen.getByRole("button", { name: "Verify credential", exact: true }),
  );
  await settle();
  expect(screen.queryByText("Private Demo Name")).toBeNull();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ACCESS_POLL_MS);
  });
  expect(screen.getByText("Private Demo Name")).toBeTruthy();
});
