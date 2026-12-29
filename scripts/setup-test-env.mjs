// Creates .env.test.local for the local test database, from the server in .env. Never overwrites it.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parse } from "dotenv";
import { checkTestEnv } from "./test-db.mjs";

const FILE = ".env.test.local";

function readEnv() {
  try {
    return readFileSync(".env");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    console.error("Missing .env. Run: npm run setup");
    process.exit(1);
  }
}

function testSettings() {
  const url = URL.parse(parse(readEnv()).DATABASE_URL ?? "");
  if (url) {
    url.pathname = "/indietracks_test";
    for (const key of [...url.searchParams.keys()]) if (key !== "schema") url.searchParams.delete(key);
  }
  const random = () => randomBytes(32).toString("base64url");
  return {
    DATABASE_URL: url?.href,
    DIRECT_URL: url?.href,
    BETTER_AUTH_SECRET: random(),
    BETTER_AUTH_URL: "http://localhost:3189",
    TEST_ACCOUNT_PASSWORD: random(),
    STORAGE_DRIVER: "local",
    STORAGE_LOCAL_DIR: "./storage/test",
  };
}

if (existsSync(FILE)) {
  console.log(`${FILE} already exists, so nothing was changed.`);
} else {
  const settings = testSettings();
  const reason = checkTestEnv(settings);
  if (reason) {
    console.error(`Refused: ${reason} Check DATABASE_URL in .env.`);
    process.exit(1);
  }
  const text = Object.entries(settings).map(([name, value]) => `${name}="${value}"\n`).join("");
  writeFileSync(FILE, text, { mode: 0o600, flag: "wx" });
  console.log(`Created ${FILE}.`);
}
