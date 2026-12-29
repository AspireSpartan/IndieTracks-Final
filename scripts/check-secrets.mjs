// Stops keys, certificates, env files and passwords from being committed or pushed.
//   --staged  files about to be committed (pre-commit hook)
//   --push    every commit about to be pushed (pre-push hook, reads refs from stdin)
//   --all     every tracked file as it is staged now
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { checkContent, checkPath } from "./secret-rules.mjs";

const git = (...args) =>
  execFileSync("git", args, { encoding: "utf8", maxBuffer: 512 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
const list = (output) => output.split("\0").filter(Boolean);

const problems = new Set();

function inspect(path, revision) {
  const reason = checkPath(path);
  const where = revision ? ` (commit ${revision.slice(0, 7)})` : "";
  if (reason) {
    problems.add(`${path}${where}: ${reason}`);
    return;
  }
  for (const hit of checkContent(git("cat-file", "blob", `${revision}:${path}`), path)) {
    problems.add(`${path}:${hit.line}${where}: ${hit.reason}`);
  }
}

// Submodules (mode 160000) have no content of their own here.
const indexFiles = () =>
  list(git("ls-files", "-s", "-z")).filter((l) => !l.startsWith("160000")).map((l) => l.slice(l.indexOf("\t") + 1));

const mode = process.argv[2];
if (mode === "--all") {
  indexFiles().forEach((path) => inspect(path, ""));
} else if (mode === "--staged") {
  const tracked = new Set(indexFiles());
  list(git("diff", "--cached", "--name-only", "--diff-filter=d", "-z"))
    .filter((path) => tracked.has(path))
    .forEach((path) => inspect(path, ""));
} else if (mode === "--push") {
  for (const line of readFileSync(0, "utf8").split("\n").filter(Boolean)) {
    const localSha = line.split(" ")[1];
    if (/^0+$/.test(localSha)) continue; // deleting a remote branch
    const commits = git("rev-list", localSha, "--not", "--remotes").split("\n").filter(Boolean);
    for (const commit of commits) {
      const entries = list(git("diff-tree", "--root", "-m", "-r", "--no-commit-id", "--diff-filter=d", "--no-renames", "-z", commit));
      for (let i = 0; i < entries.length; i += 2) {
        if (entries[i].split(" ")[1] !== "160000") inspect(entries[i + 1], commit);
      }
    }
  }
} else {
  console.error("Usage: node scripts/check-secrets.mjs --staged | --push | --all");
  process.exit(2);
}

if (problems.size > 0) {
  console.error("\nBLOCKED: possible secrets found\n");
  for (const problem of problems) console.error(`  ${problem}`);
  console.error("\nRemove them (git rm --cached <file>) and keep real values in .env.");
  console.error("If the secret was already committed, rewrite that commit and replace the secret.\n");
  process.exit(1);
}
console.log("Secret check passed.");
