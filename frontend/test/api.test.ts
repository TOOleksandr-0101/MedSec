import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, request } from "../src/api";
afterEach(() => vi.unstubAllGlobals());
describe("API transport contract", () => {
  it("sends credentials and an empty JSON body for a bodyless POST, and handles 204", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await request("/auth/logout", { method: "POST" })).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/auth/logout",
      expect.objectContaining({
        credentials: "include",
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      }),
    );
  });
  it("unwraps the actual data envelope", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(Response.json({ data: { grants: [] } })),
    );
    expect(await request("/grants")).toEqual({ grants: [] });
  });
  it("preserves validation details and the request reference", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json(
          {
            error: {
              code: "VALIDATION_ERROR",
              message: "Check your input",
              requestId: "ref-1",
              details: [{ path: "durationDays", message: "Too large" }],
            },
          },
          { status: 400 },
        ),
      ),
    );
    await expect(
      request("/grants", { method: "POST", body: { durationDays: 91 } }),
    ).rejects.toMatchObject({
      status: 400,
      code: "VALIDATION_ERROR",
      requestId: "ref-1",
      details: [{ path: "durationDays", message: "Too large" }],
    });
  });
  it("expires a session on authenticated 401 but preserves login errors", async () => {
    const listener = vi.fn();
    window.addEventListener("medsec:session-expired", listener);
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockImplementation(() =>
          Promise.resolve(
            Response.json(
              { error: { code: "UNAUTHENTICATED", message: "Sign in" } },
              { status: 401 },
            ),
          ),
        ),
    );
    await expect(request("/credentials")).rejects.toBeInstanceOf(ApiError);
    expect(listener).toHaveBeenCalledTimes(1);
    await expect(
      request("/auth/login", { method: "POST" }),
    ).rejects.toBeInstanceOf(ApiError);
    expect(listener).toHaveBeenCalledTimes(1);
    window.removeEventListener("medsec:session-expired", listener);
  });
});

it("discards a late response from a previous login", async () => {
  const { invalidateSessionRequests } = await import("../src/api");
  let resolve: ((response: Response) => void) | undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    ),
  );
  const pending = request("/credentials");
  invalidateSessionRequests();
  resolve!(
    Response.json({ data: { credentials: [{ medical: "synthetic" }] } }),
  );
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
});

it("does not publish an aborted response even if a transport resolves late", async () => {
  const controller = new AbortController();
  let resolve: ((response: Response) => void) | undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    ),
  );
  const pending = request("/credentials", { signal: controller.signal });
  controller.abort();
  resolve!(Response.json({ data: { credentials: [] } }));
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
});

it.each([[503, ""], [502, "<html>Bad gateway</html>"], [500, '{"error":']])(
  "handles non-JSON HTTP %s without exposing parser details", async (status, body) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body, { status })));
    await expect(request("/credentials")).rejects.toMatchObject({
      status, code: "REQUEST_FAILED",
      message: "The service is temporarily unavailable. Please try again later.",
    });
  },
);
it("expires an authenticated session even when a 401 body is empty", async () => {
  const listener = vi.fn();
  window.addEventListener("medsec:session-expired", listener);
  try {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 401 })));
    await expect(request("/grants")).rejects.toMatchObject({ status: 401 });
    expect(listener).toHaveBeenCalledTimes(1);
  } finally { window.removeEventListener("medsec:session-expired", listener); }
});
it.each(["", "not JSON", "null", "{}"])("rejects an invalid successful envelope: %s", async (body) => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body, { status: 200 })));
  await expect(request("/credentials")).rejects.toMatchObject({
    status: 200, code: "INVALID_RESPONSE",
    message: "The service returned an unexpected response. Please try again later.",
  });
});
