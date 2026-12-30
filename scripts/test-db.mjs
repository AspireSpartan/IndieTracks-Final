// Runs a command on the local test database, and refuses to start it on any other.
//   node scripts/test-db.mjs <node arguments>
import { spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const DATABASE = "indietracks_test";
const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"];

/** Returns the reason these settings may not be used, or null. The value itself is never returned. */
export function checkTestEnv(env) {
  // DIRECT_URL too: Prisma prefers it, and would otherwise take it from .env.
  for (const name of ["DATABASE_URL", "DIRECT_URL"]) {
    const url = URL.parse(env[name] ?? "");
    if (!url) return `${name} is not set to a URL.`;
    if (!["postgresql:", "postgres:"].includes(url.protocol)) return `${name} is not a PostgreSQL URL.`;
    if (!LOCAL_HOSTS.includes(url.hostname)) return `${name} does not point to this computer.`;
    if (url.pathname !== `/${DATABASE}`) return `${name} does not name the ${DATABASE} database.`;
    // A parameter such as host= can send a local-looking URL somewhere else.
    if ([...url.searchParams.keys()].some((key) => key !== "schema")) return `${name} has a parameter other than schema.`;
  }
  if (env.STORAGE_DRIVER !== "local") return "STORAGE_DRIVER must be local.";
  if (resolve(env.STORAGE_LOCAL_DIR ?? "") !== resolve("storage/test")) return "STORAGE_LOCAL_DIR must be ./storage/test.";
  return null;
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

function run(args) {
  if (args.length === 0) fail("Usage: node scripts/test-db.mjs <node arguments>");
  try {
    process.loadEnvFile(".env.test.local"); // Variables already set in the shell win, and are checked below.
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    fail("Missing .env.test.local. Run: npm run test:db:setup");
  }
  const reason = checkTestEnv(process.env);
  if (reason) fail(`Refused: ${reason}`);
  // A test run sends no real email. Next.js reads .env too, but keeps a variable that is already set, even an empty one.
  process.env.RESEND_API_KEY = "";
  process.env.EMAIL_FROM = "";
  process.exit(spawnSync(process.execPath, args, { stdio: "inherit" }).status ?? 1);
}

const invoked = process.argv[1];
if (invoked && realpathSync.native(invoked) === realpathSync.native(fileURLToPath(import.meta.url))) {
  run(process.argv.slice(2));
}
