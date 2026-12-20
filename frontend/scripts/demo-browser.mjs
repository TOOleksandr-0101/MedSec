import { chromium } from "@playwright/test";
import { createInterface } from "node:readline/promises";

const password = process.env.MEDSEC_TEST_PASSWORD;
if (!password)
  throw new Error(
    "Set MEDSEC_TEST_PASSWORD locally to the existing synthetic seed password.",
  );
const origin = "http://localhost:5173";
const contexts = [];
let browser;
let input;
let stage = "starting Chrome";
try {
  browser = await chromium.launch({
    channel: "chrome",
    headless: false,
    args: ["--window-size=1920,1080"],
  });
  for (const role of ["clinic", "student", "university"]) {
    stage = `preparing the ${role} session`;
    const context = await browser.newContext({
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 1,
    });
    contexts.push(context);
    const page = await context.newPage();
    await page.goto(origin);
    await page.getByLabel("Email address").fill(`${role}@medsec.demo`);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in to workspace" }).click();
    await page.getByRole("button", { name: "Sign out" }).waitFor();
    const response = await page.request.get(`${origin}/api/auth/me`);
    const session = await response.json();
    if (
      !response.ok() ||
      session.data?.user?.role !== role ||
      session.data?.user?.email !== `${role}@medsec.demo`
    )
      throw new Error("Role check failed.");
    if (await page.locator('input[type="password"]').count())
      throw new Error("Authentication screen is still visible.");
    console.log(
      `${role[0].toUpperCase() + role.slice(1)} ready in an independent browser context.`,
    );
  }
  stage = "waiting for the rehearsal to finish";
  console.log(
    "All three sessions are ready. Authentication is complete. Recording has not started.",
  );
  console.log(
    "Keep private-data panels, developer tools and terminals out of the recording.",
  );
  input = createInterface({ input: process.stdin, output: process.stdout });
  await input.question(
    "Press Enter after the rehearsal to close the three contexts.",
  );
} catch {
  // Raw Playwright errors may include input arguments. Suppress them so a failed
  // password fill cannot print the password into a terminal or shared recording.
  console.error(
    `Demo preparation failed while ${stage}. Check Chrome availability, the backend and local seed credentials. Browser error details are suppressed to protect credentials.`,
  );
  process.exitCode = 1;
} finally {
  input?.close();
  await Promise.allSettled(contexts.map((context) => context.close()));
  if (browser) await browser.close();
}
