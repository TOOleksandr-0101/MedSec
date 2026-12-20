import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const repository = fileURLToPath(new URL("../../", import.meta.url));
const git = (...args) =>
  execFileSync("git", args, { cwd: repository, encoding: "utf8" }).trim();
git("fetch", "origin");
const sha = git("rev-parse", "origin/main");
const files = git("ls-tree", "-r", "--name-only", "origin/main").split("\n");
if (
  !files.includes("frontend/package-lock.json") ||
  !files.includes("backend/package-lock.json")
) {
  console.log(
    `BLOCKED: main at ${sha} does not contain both reviewed components. Wait for team-approved merges.`,
  );
  process.exitCode = 2;
} else {
  const destination = join(
    mkdtempSync(join(tmpdir(), "medsec-main-qa-")),
    "MedSec",
  );
  execFileSync(
    "git",
    [
      "clone",
      "--branch",
      "main",
      "--single-branch",
      git("remote", "get-url", "origin"),
      destination,
    ],
    { stdio: "inherit" },
  );
  const actual = execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: destination,
    encoding: "utf8",
  }).trim();
  if (
    !existsSync(join(destination, "frontend/package-lock.json")) ||
    !existsSync(join(destination, "backend/package-lock.json"))
  )
    throw new Error("Merged components missing from clean checkout.");
  console.log(
    `Clean main checkout prepared at ${destination}, commit ${actual}.`,
  );
  for (const component of ["backend", "frontend"]) {
    const cwd = join(destination, component);
    execFileSync(
      "npm",
      ["ci", "--cache", join(destination, "..", "npm-cache")],
      { cwd, stdio: "inherit" },
    );
    execFileSync("npm", ["run", "typecheck"], { cwd, stdio: "inherit" });
  }
  console.log(
    "Install and typecheck passed. Start an isolated backend and simulator from this checkout before the runtime tests.",
  );
  console.log(
    "Export MEDSEC_TEST_PASSWORD locally, then run frontend npm test, npm run build and npm run test:e2e.",
  );
  console.log(
    "The runtime workflow is pending until those services have started.",
  );
}
