import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { NetworkStatus, ErrorNotice } from "../src/components/ui";
import { ApiError } from "../src/api";
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
it("reports disconnected blockchain service from the health envelope", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue(
        Response.json({
          data: {
            status: "ok",
            blockchain: { reachable: false, mode: null, network: null },
          },
        }),
      ),
  );
  render(<NetworkStatus />);
  expect(
    await screen.findByText("Blockchain service disconnected"),
  ).toBeTruthy();
});
it("reports backend disconnection when the network request fails", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
  );
  render(<NetworkStatus />);
  expect(await screen.findByText("Backend disconnected")).toBeTruthy();
});
it("preserves actionable blockchain registration failure and request reference", () => {
  render(
    <ErrorNotice
      error={
        new ApiError(
          503,
          "BLOCKCHAIN_UNAVAILABLE",
          "Blockchain service is unavailable. Try again later.",
          "request-42",
        )
      }
    />,
  );
  expect(screen.getByRole("alert").textContent).toContain(
    "Blockchain service is unavailable",
  );
  expect(screen.getByText("Reference request-42")).toBeTruthy();
});
