import { describe, expect, it } from "vitest";
import { checkContent, checkPath } from "../scripts/secret-rules.mjs";

// Fake secrets are assembled at run time so this file does not trip the scanner itself.
const fake = (...parts: string[]) => parts.join("");

describe("checkPath", () => {
  it.each([
    ".env", ".env.local", ".env.cloud", "apps/web/.env.production", "certs/server.pem", "tls.key", "site.crt",
    "id_ed25519", "my-service-account.json", "app-firebase-adminsdk-x1.json", "backup.dump", "debug.log",
  ])("blocks %s", (path) => expect(checkPath(path)).toBeTruthy());

  it.each([".env.example", ".env.cloud.example", "src/lib/env.ts", "package.json", "src/keyboard.ts"])(
    "allows %s",
    (path) => expect(checkPath(path)).toBeNull(),
  );
});

describe("checkContent", () => {
  it.each([
    ["private key", fake("-----BEGIN RSA PRIV", "ATE KEY-----")],
    ["AWS key", fake("AKIA", "ABCDEFGHIJKLMNOP")],
    ["Google key", fake("AIza", "x".repeat(35))],
    ["GitHub token", fake("ghp_", "a1".repeat(18))],
    ["Supabase key", fake("sb_sec", "ret_", "a1b2".repeat(6))],
    ["JWT", fake("eyJ", "hbGciOiJIUzI1", ".eyJ", "yb2xlIjoic2Vydm", ".c2lnbmF0dXJl")],
    ["cloud database URL", fake("postgresql://admin:", "hunter2hunter2", "@db.abc.supabase.co:5432/postgres")],
    ["quoted secret", fake("const apiSecret = ", '"kd83hs9f7a6b5c4d"')],
    ["env line", fake("BETTER_AUTH_SEC", "RET=", "kd83hs9f", "7a6b5c4dxx")],
  ])("finds a %s", (_name, text) => expect(checkContent(text)).not.toHaveLength(0));

  it("reads UTF-16 files, which Windows PowerShell writes by default", () => {
    const utf16 = Buffer.from(fake("AKIA", "ABCDEFGHIJKLMNOP"), "utf16le").toString("utf8");
    expect(checkContent(utf16)).toHaveLength(1);
  });

  it("allows local databases, placeholders and code that reads the environment", () => {
    const text = [
      "postgresql://postgres:postgres@localhost:5432/indietracks",
      "postgresql://postgres.PROJECT_REF:PASSWORD@REGION.pooler.supabase.com:6543/postgres",
      "const secret = process.env.BETTER_AUTH_SECRET;",
      'BETTER_AUTH_SECRET=""',
    ].join("\n");
    expect(checkContent(text)).toEqual([]);
  });
});
