import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: "./test/e2e",
  timeout: 90000,
  workers: 1,
  use: {
    baseURL: "http://localhost:5173",
    channel: "chrome",
    trace: "off",
    screenshot: "off",
    ...devices["Desktop Chrome"],
  },
});
