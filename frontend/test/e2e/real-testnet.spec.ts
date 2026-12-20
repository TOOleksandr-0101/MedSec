import { expect, test, type Page } from "@playwright/test";
const password = process.env.MEDSEC_TEST_PASSWORD;
const credentialId = process.env.MEDSEC_REAL_CREDENTIAL_ID;
test.skip(
  process.env.MEDSEC_REAL_TESTNET !== "1" || !password || !credentialId,
  "Opt-in only. Supply a synthetic credential already anchored on testnet with wallet-owner authorization. This scenario never broadcasts transactions.",
);
async function login(page: Page, email: string) {
  await page.goto("/");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password!);
  await page.getByRole("button", { name: "Sign in to workspace" }).click();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
}
test("pre-authorized, previously confirmed testnet credential passes all checks", async ({
  page,
}) => {
  let broadcasts = 0;
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      /\/api\/credentials\/[^/]+\/anchor$/.test(request.url())
    )
      broadcasts++;
  });
  await login(page, "clinic@medsec.demo");
  const response = await page.request.get(
    `/api/credentials/${credentialId}/anchor`,
  );
  expect(response.ok()).toBe(true);
  const anchor = (await response.json()).data.blockchain;
  expect(anchor.status).toBe("confirmed");
  expect(anchor.mode).toBe("zcash-testnet");
  expect(anchor.network).toBe("testnet");
  expect(anchor.confirmations).toBeGreaterThanOrEqual(1);
  await page.getByRole("button", { name: "Sign out" }).click();
  await login(page, "student@medsec.demo");
  const organizations = await page.request.get(
    "/api/organizations?type=university",
  );
  const university = (await organizations.json()).data.organizations.find(
    (item: { name: string }) => item.name === "Demo Technical University",
  );
  expect(university).toBeTruthy();
  const grantsResponse = await page.request.get("/api/grants?status=active");
  let grant = (await grantsResponse.json()).data.grants.find(
    (item: { credentialId: string; university: { id: string } }) =>
      item.credentialId === credentialId &&
      item.university.id === university.id,
  );
  if (!grant) {
    const card = page.locator(`[data-credential-id="${credentialId}"]`);
    await card.getByRole("button", { name: "Share access" }).click();
    const dialog = page.getByRole("dialog");
    await dialog
      .getByRole("combobox", { name: "University", exact: true })
      .selectOption(university.id);
    await dialog.getByRole("button", { name: "Grant access" }).click();
    await expect(dialog).not.toBeVisible();
    const created = await page.request.get("/api/grants?status=active");
    grant = (await created.json()).data.grants.find(
      (item: { credentialId: string; university: { id: string } }) =>
        item.credentialId === credentialId &&
        item.university.id === university.id,
    );
  }
  expect(grant).toBeTruthy();
  await page.getByRole("button", { name: "Sign out" }).click();
  await login(page, "university@medsec.demo");
  await page
    .locator(`[data-grant-id="${grant.id}"]`)
    .getByRole("button", { name: "Review & verify" })
    .click();
  const review = page.getByRole("dialog");
  await review
    .getByRole("button", { name: "Verify credential", exact: true })
    .click();
  await expect(
    review.getByRole("heading", { name: "VALID", exact: true }),
  ).toBeVisible({ timeout: 20000 });
  await expect(review.locator(".check-row")).toHaveCount(7);
  await expect(
    review
      .locator(".check-row")
      .filter({ hasText: "BLOCKCHAIN ANCHOR" })
      .getByText("PASS", { exact: true }),
  ).toBeVisible();
  expect(broadcasts).toBe(0);
});
