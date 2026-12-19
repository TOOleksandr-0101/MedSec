import { test, expect, type Page } from "@playwright/test";
const password = process.env.MEDSEC_TEST_PASSWORD;
test.skip(
  !password || process.env.MEDSEC_REAL_TESTNET === "1",
  "Set MEDSEC_TEST_PASSWORD to the seeded backend password. Start the backend, blockchain simulator and Vite first.",
);
async function login(page: Page, email: string) {
  await page.goto("/");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password!);
  await page.getByRole("button", { name: "Sign in to workspace" }).click();
  const authenticatedControl = page
    .getByRole("button", { name: "Sign out", exact: true })
    .or(page.getByRole("button", { name: "Open navigation", exact: true }))
    .filter({ visible: true });
  await expect(authenticatedControl).toBeVisible();
  const session = await page.request.get("/api/auth/me");
  expect(session.ok()).toBe(true);
  expect((await session.json()).data.user.email).toBe(email);
}
test("clinic → student → university → modified copy → access revocation", async ({
  browser,
}) => {
  const clinicContext = await browser.newContext();
  const studentContext = await browser.newContext();
  const universityContext = await browser.newContext();
  const clinic = await clinicContext.newPage();
  const student = await studentContext.newPage();
  const university = await universityContext.newPage();
  const errors: string[] = [];
  for (const page of [clinic, student, university])
    page.on("pageerror", (error) => errors.push(error.message));
  const holder = `Synthetic Student ${Date.now()}`;
  try {
    await login(clinic, "clinic@medsec.demo");
    await clinic
      .getByRole("button", { name: "Issue credential", exact: true })
      .click();
    const issue = clinic.getByRole("dialog");
    await issue.getByLabel("Full name", { exact: true }).fill(holder);
    await issue
      .getByRole("button", { name: "Issue credential", exact: true })
      .click();
    await expect(issue).not.toBeVisible();
    const card = clinic.locator("article").filter({ hasText: holder });
    await card.getByRole("button", { name: "View credential" }).click();
    const details = clinic.getByRole("dialog");
    await details.getByRole("button", { name: "Register commitment" }).click();
    await expect(
      details.getByText("SIMULATED — not on Zcash", { exact: true }),
    ).toBeVisible();
    await expect(
      details.getByRole("button", { name: "Register commitment" }),
    ).toHaveCount(0);
    await expect
      .poll(
        async () => {
          const response = await clinic.request.get("/api/credentials");
          const data = await response.json();
          return data.data.credentials.find(
            (item: { claims: { holderName: string } }) =>
              item.claims.holderName === holder,
          )?.blockchain.status;
        },
        { timeout: 20000 },
      )
      .toBe("confirmed");
    await details.getByRole("button", { name: "Close dialog" }).click();

    await login(student, "student@medsec.demo");
    const studentCard = student.locator("article").filter({ hasText: holder });
    await studentCard.getByRole("button", { name: "Share access" }).click();
    const share = student.getByRole("dialog");
    await expect(share.getByRole("checkbox").nth(0)).toBeChecked();
    await expect(share.getByRole("checkbox").nth(0)).toBeDisabled();
    await expect(share.getByRole("checkbox").nth(2)).toBeDisabled();
    await share
      .getByRole("combobox", { name: "University", exact: true })
      .selectOption({ label: "Demo Technical University" });
    await share.getByRole("button", { name: "Grant access" }).click();
    await expect(share).not.toBeVisible();
    await student.getByRole("link", { name: "Access permissions" }).click();

    await login(university, "university@medsec.demo");
    const universityCard = university
      .locator("article")
      .filter({ hasText: holder });
    // Grant student labels are account display names, independent of the signed holderName.
    const reviewButton = universityCard.getByRole("button", {
      name: "Review & verify",
    });
    if (await reviewButton.count()) await reviewButton.click();
    else
      await university
        .getByRole("button", { name: "Review & verify" })
        .first()
        .click();
    const review = university.getByRole("dialog");
    await expect(review.getByText(holder, { exact: true })).toBeVisible();
    await expect(
      review.getByText("Date of birth", { exact: true }),
    ).toHaveCount(0);
    await review
      .getByRole("button", { name: "Verify credential", exact: true })
      .click();
    await expect(
      review.getByRole("heading", { name: "INDETERMINATE" }),
    ).toBeVisible();
    await expect(review.locator(".check-row")).toHaveCount(7);
    await review
      .getByRole("button", { name: "Test modified credential", exact: true })
      .click();
    await expect(
      review.getByRole("heading", { name: "INVALID", exact: true }),
    ).toBeVisible();
    const integrity = review
      .locator(".check-row")
      .filter({ hasText: "DISCLOSURE INTEGRITY" });
    await expect(integrity.getByText("FAIL", { exact: true })).toBeVisible();
    await expect(review.getByText("Yes", { exact: true })).toBeVisible();

    const permission = student.locator(".permission-row").first();
    await permission.getByRole("button", { name: "Revoke access" }).click();
    await student.getByRole("button", { name: "Confirm revocation" }).click();
    await expect(
      university.getByText("Access is no longer available.", { exact: false }),
    ).toBeVisible({ timeout: 15000 });
    await expect(review.locator(".claim-list")).toHaveCount(0);
    await expect(
      review.getByRole("button", { name: "Verify credential", exact: true }),
    ).toHaveCount(0);
    await student.getByRole("button", { name: "Revoked", exact: true }).click();
    await expect(student.locator(".permission-row").first()).toContainText(
      "revoked",
    );
    await student.getByRole("link", { name: "Access history" }).click();
    await expect(student.locator(".audit-row").first()).toBeVisible();
    await university.getByRole("button", { name: "Close dialog" }).click();
    await university
      .getByRole("link", { name: "Verifications", exact: true })
      .click();
    await expect(university.locator(".history-row").first()).toBeVisible();
    await student.getByRole("button", { name: "Sign out" }).click();
    await expect(student.getByLabel("Email address")).toBeVisible();
    expect(await student.evaluate(() => localStorage.length)).toBe(0);
    expect(errors).toEqual([]);
  } finally {
    await clinicContext.close();
    await studentContext.close();
    await universityContext.close();
  }
});
test("mobile navigation, responsive login and disconnected service", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await login(page, "student2@medsec.demo");
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("link", { name: "Access permissions" }).click();
  await expect(
    page.getByRole("heading", { name: "Access permissions" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  // Exercise the component's real unavailable response handling without changing the shared backend.
  await page.route("**/api/health", (route) =>
    route.fulfill({
      json: {
        data: {
          status: "ok",
          blockchain: { reachable: false, mode: null, network: null },
        },
      },
    }),
  );
  await page.reload();
  await expect(
    page.getByText("Blockchain service disconnected", { exact: true }),
  ).toBeVisible();
});
