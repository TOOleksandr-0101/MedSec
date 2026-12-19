import { afterAll, beforeAll, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../../src/App";
const password = process.env.MEDSEC_TEST_PASSWORD;
const nativeFetch = globalThis.fetch;
let cookie = "";
let role = "";
const requests: { path: string; role: string }[] = [];
beforeAll(() => {
  if (!password) return;
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
  vi.stubGlobal(
    "fetch",
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      requests.push({ path, role });
      const headers = new Headers(init?.headers);
      headers.set("Origin", "http://localhost:5173");
      if (cookie) headers.set("Cookie", cookie);
      const response = await nativeFetch(`http://localhost:3001${path}`, {
        ...init,
        headers,
      });
      const session = response.headers.get("set-cookie");
      if (session) cookie = session.split(";")[0];
      return response;
    },
  );
});
afterAll(() => {
  cleanup();
  vi.unstubAllGlobals();
});
it.skipIf(!password)(
  "completes all seven steps against the real backend and blockchain simulator",
  async () => {
    const user = userEvent.setup();
    render(<App />);
    async function login(email: string) {
      role = email.split("@")[0];
      await waitFor(() =>
        expect(screen.getByLabelText("Email address")).toBeTruthy(),
      );
      fireEvent.change(screen.getByLabelText("Email address"), {
        target: { value: email },
      });
      fireEvent.change(screen.getByLabelText("Password"), {
        target: { value: password },
      });
      await user.click(
        screen.getByRole("button", { name: "Sign in to workspace" }),
      );
      await waitFor(() =>
        expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy(),
      );
    }
    async function logout() {
      await user.click(screen.getByRole("button", { name: "Sign out" }));
      await waitFor(() =>
        expect(screen.getByLabelText("Email address")).toBeTruthy(),
      );
    }
    await login("clinic@medsec.demo");
    await user.click(
      screen.getByRole("button", { name: "Issue credential", exact: true }),
    );
    let dialog = within(screen.getByRole("dialog"));
    expect(
      (
        screen
          .getByRole("dialog")
          .querySelector(".clinical-fields") as HTMLDetailsElement
      ).open,
    ).toBe(false);
    const holder = `Synthetic integration ${Date.now()}`;
    fireEvent.change(dialog.getByLabelText("Full name"), {
      target: { value: holder },
    });
    await user.click(
      dialog.getByRole("button", { name: "Issue credential", exact: true }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const card = (await screen.findByRole("heading", { name: holder })).closest(
      "article",
    )!;
    await user.click(
      within(card).getByRole("button", { name: "View credential" }),
    );
    dialog = within(screen.getByRole("dialog"));
    await user.click(
      dialog.getByRole("button", { name: "Register commitment" }),
    );
    await waitFor(() =>
      expect(dialog.getByText("SIMULATED — not on Zcash")).toBeTruthy(),
    );
    await waitFor(
      () => expect(dialog.queryByText(/Waiting for confirmation/)).toBeNull(),
      { timeout: 15000 },
    );
    await user.click(dialog.getByRole("button", { name: "Close dialog" }));
    await logout();
    await login("student@medsec.demo");
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: holder })).toBeTruthy(),
    );
    const studentCard = screen
      .getByRole("heading", { name: holder })
      .closest("article")!;
    await user.click(
      within(studentCard).getByRole("button", { name: "Share access" }),
    );
    dialog = within(screen.getByRole("dialog"));
    await waitFor(() =>
      expect(
        dialog.getByRole("option", { name: "Demo Technical University" }),
      ).toBeTruthy(),
    );
    fireEvent.change(dialog.getByRole("combobox", { name: "University" }), {
      target: { value: "22222222-2222-4222-8222-222222222222" },
    });
    expect(
      (dialog.getByRole("checkbox", { name: /Full name/ }) as HTMLInputElement)
        .disabled,
    ).toBe(true);
    expect(
      (
        dialog.getByRole("checkbox", {
          name: /Fitness for study/,
        }) as HTMLInputElement
      ).checked,
    ).toBe(true);
    await user.click(dialog.getByRole("button", { name: "Grant access" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await logout();
    await login("university@medsec.demo");
    // Identify the newly issued credential through the role-scoped grant list.
    const grantsResponse = await fetch("/api/grants?status=active");
    const grants = (await grantsResponse.json()).data.grants;
    const latestGrant = grants[0];
    await waitFor(() =>
      expect(
        screen.getAllByRole("button", { name: "Review & verify" }).length,
      ).toBeGreaterThan(0),
    );
    const buttons = screen.getAllByRole("button", { name: "Review & verify" });
    const matchingIndex = grants.findIndex(
      (grant: { id: string }) => grant.id === latestGrant.id,
    );
    await user.click(buttons[matchingIndex]);
    dialog = within(screen.getByRole("dialog"));
    await waitFor(() => expect(dialog.getByText(holder)).toBeTruthy());
    expect(dialog.queryByText("Date of birth", { exact: true })).toBeNull();
    await user.click(
      dialog.getByRole("button", { name: "Verify credential", exact: true }),
    );
    await waitFor(() =>
      expect(
        dialog.getByRole("heading", { name: "INDETERMINATE" }),
      ).toBeTruthy(),
    );
    expect(
      screen.getByRole("dialog").querySelectorAll(".check-row"),
    ).toHaveLength(7);
    await user.click(
      dialog.getByRole("button", { name: "Test modified credential" }),
    );
    await waitFor(() =>
      expect(
        dialog.getByRole("heading", { name: "INVALID", exact: true }),
      ).toBeTruthy(),
    );
    const failed = Array.from(
      screen.getByRole("dialog").querySelectorAll(".check-row"),
    ).find((row) => row.textContent?.includes("DISCLOSURE INTEGRITY"))!;
    expect(failed.textContent).toContain("FAIL");
    await user.click(dialog.getByRole("button", { name: "Close dialog" }));
    await logout();
    await login("student@medsec.demo");
    await user.click(screen.getByRole("link", { name: "Access permissions" }));
    await waitFor(() =>
      expect(
        document.querySelectorAll(".permission-row").length,
      ).toBeGreaterThan(0),
    );
    const permissions = document.querySelectorAll(".permission-row");
    await user.click(
      within(permissions[0] as HTMLElement).getByRole("button", {
        name: "Revoke access",
      }),
    );
    await user.click(
      screen.getByRole("button", { name: "Confirm revocation" }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await logout();
    await login("university@medsec.demo");
    const revoked = await fetch(`/api/grants/${latestGrant.id}/presentation`);
    expect(revoked.status).toBe(403);
    expect(
      requests.filter(
        (item) => item.role === "university" && item.path.endsWith("/private"),
      ),
    ).toHaveLength(0);
    await logout();
    expect(screen.queryByText(holder)).toBeNull();
    // Vitest aliases window and document.defaultView to the Node global.
    // Its jsdom instance retains the actual browser window on Node >= 25.
    const browserWindow = (globalThis as typeof globalThis & {
      jsdom: { window: Window };
    }).jsdom.window;
    expect(browserWindow.document).toBe(document);
    expect(browserWindow.localStorage.length).toBe(0);
  },
  60000,
);
