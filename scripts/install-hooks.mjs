// Runs on `npm install`: points Git at .githooks so the secret check is always on.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

if (existsSync(".git") && !process.env.CI) {
  execFileSync("git", ["config", "core.hooksPath", ".githooks"], { stdio: "inherit" });
  console.log("Git hooks installed: commits and pushes are checked for secrets.");
}
