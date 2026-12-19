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
  } = {},
): Promise<T> {
  const method = options.method ?? "GET";
  const response = await fetch(`/api${path}`, {
    method,
    credentials: "include",
    cache: "no-store",
    signal: options.signal,
    headers:
      method === "POST" ? { "Content-Type": "application/json" } : undefined,
    body: method === "POST" ? JSON.stringify(options.body ?? {}) : undefined,
  });
  if (response.status === 204) return undefined as T;
  const payload = await response.json();
  if (!response.ok) {
    const error = payload.error;
    if (
      response.status === 401 &&
      path !== "/auth/login" &&
      path !== "/auth/me"
    )
      window.dispatchEvent(new Event("medsec:session-expired"));
    throw new ApiError(
      response.status,
      error?.code ?? "REQUEST_FAILED",
      error?.message ?? "The request could not be completed.",
      error?.requestId,
      error?.details,
    );
  }
  return payload.data as T;
}
