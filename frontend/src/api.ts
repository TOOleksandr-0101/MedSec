// Responses from an earlier login must never populate a newer session.
let sessionEpoch = 0;
export function invalidateSessionRequests() {
  sessionEpoch++;
}
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public requestId?: string,
    public details?: { path: string; message: string }[],
  ) {
    super(message);
  }
}
export async function request<T>(
  path: string,
  options: {
    signal?: AbortSignal;
    body?: unknown;
    method?: "GET" | "POST";
    timeoutMs?: number;
  } = {},
): Promise<T> {
  const method = options.method ?? "GET";
  const epoch = sessionEpoch;
  const timeout = AbortSignal.timeout(options.timeoutMs ?? 12000);
  const signal = options.signal
    ? AbortSignal.any([options.signal, timeout])
    : timeout;
  const response = await fetch(`/api${path}`, {
    method,
    credentials: "include",
    cache: "no-store",
    signal,
    headers:
      method === "POST" ? { "Content-Type": "application/json" } : undefined,
    body: method === "POST" ? JSON.stringify(options.body ?? {}) : undefined,
  });
  if (signal.aborted || epoch !== sessionEpoch)
    throw new DOMException("Outdated session response", "AbortError");
  if (response.status === 204) return undefined as T;
  // Proxy outages can return HTML or an empty body. Never show parser errors.
  const text = await response.text();
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    payload = undefined;
  }
  if (signal.aborted || epoch !== sessionEpoch)
    throw new DOMException("Outdated session response", "AbortError");
  if (!response.ok) {
    const error = payload?.error;
    if (
      response.status === 401 &&
      path !== "/auth/login" &&
      path !== "/auth/me"
    )
      window.dispatchEvent(new Event("medsec:session-expired"));
    throw new ApiError(
      response.status,
      error?.code ?? "REQUEST_FAILED",
      error?.message ??
        (response.status >= 500
          ? "The service is temporarily unavailable. Please try again later."
          : "The request could not be completed. Please try again."),
      error?.requestId,
      error?.details,
    );
  }
  if (!payload || typeof payload !== "object" || !("data" in payload))
    throw new ApiError(
      response.status,
      "INVALID_RESPONSE",
      "The service returned an unexpected response. Please try again later.",
    );
  return payload.data as T;
}
