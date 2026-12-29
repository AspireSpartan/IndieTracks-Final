// Creates .env from .env.example with a fresh random secret. Never overwrites an existing .env.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

if (existsSync(".env")) {
  console.log(".env already exists, so nothing was changed.");
} else {
  const secret = randomBytes(32).toString("base64url");
  const env = readFileSync(".env.example", "utf8").replace('BETTER_AUTH_SECRET=""', () => `BETTER_AUTH_SECRET="${secret}"`);
  writeFileSync(".env", env, { mode: 0o600 });
  console.log("Created .env. Next: set DATABASE_URL to your PostgreSQL user and password.");
}
