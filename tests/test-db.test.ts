import { execFile, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseEnv } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkTestEnv } from "../scripts/test-db.mjs";

const db = (name: string, host = "localhost", query = "") => `postgresql://app:PASSWORD@${host}:5432/${name}${query}`;
const good = {
  DATABASE_URL: db("indietracks_test"),
  DIRECT_URL: db("indietracks_test"),
  STORAGE_DRIVER: "local",
  STORAGE_LOCAL_DIR: "./storage/test",
};

describe("checkTestEnv", () => {
  it.each(["localhost", "127.0.0.1", "[::1]"])("accepts indietracks_test on %s", (host) => {
    const url = db("indietracks_test", host, "?schema=public");
    expect(checkTestEnv({ ...good, DATABASE_URL: url, DIRECT_URL: url })).toBeNull();
  });

  it.each([
    ["the development database", { DATABASE_URL: db("indietracks") }],
    ["a name that only starts the same", { DATABASE_URL: db("indietracks_test_old") }],
    ["a remote host", { DATABASE_URL: db("indietracks_test", "db.abc.supabase.co") }],
    ["a missing DATABASE_URL", { DATABASE_URL: undefined }],
    ["a missing DIRECT_URL", { DIRECT_URL: undefined }],
    ["a DIRECT_URL for another database", { DIRECT_URL: db("indietracks") }],
    ["another protocol", { DIRECT_URL: "mysql://localhost/indietracks_test" }],
    ["a host parameter", { DATABASE_URL: db("indietracks_test", "localhost", "?host=db.abc.supabase.co") }],
    ["supabase storage", { STORAGE_DRIVER: "supabase" }],
    ["an unset storage driver", { STORAGE_DRIVER: undefined }],
    ["the development storage folder", { STORAGE_LOCAL_DIR: "./storage" }],
  ])("refuses %s without printing the value", (_name, change) => {
    const reason = checkTestEnv({ ...good, ...change });
    expect(reason).toBeTruthy();
    expect(reason).not.toMatch(/PASSWORD|:\/\/|supabase\.co/);
  });
});

/** An empty project folder, and a process environment with none of the checked settings. */
let folder: string;
const bare = { ...process.env };
for (const name of Object.keys(good)) delete bare[name];
beforeEach(() => void (folder = mkdtempSync(join(tmpdir(), "test-db-"))));
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const node = (...args: string[]) => spawnSync(process.execPath, args, { cwd: folder, env: bare, encoding: "utf8" });
const envFile = (values: Record<string, string>) =>
  writeFileSync(join(folder, ".env.test.local"), Object.entries(values).map(([k, v]) => `${k}="${v}"\n`).join(""));

describe("the test-db wrapper", () => {
  const wrapper = resolve("scripts/test-db.mjs");
  const command = ["-e", "process.stdout.write('ran'); process.exit(7)"];

  it("starts the command with the file's settings and passes its exit code on", () => {
    envFile(good);
    const result = node(wrapper, ...command);
    expect([result.stdout, result.status]).toEqual(["ran", 7]);
  });

  // Next.js also reads .env, but leaves a variable that is already set, even an empty one.
  it.each(["the shell", ".env.test.local"])("leaves no way to send real email, with settings from %s", (source) => {
    const email = { RESEND_API_KEY: "re_example_key", EMAIL_FROM: "no-reply@your-domain.example" };
    envFile(source === ".env.test.local" ? { ...good, ...email } : good);
    writeFileSync(join(folder, ".env"), `RESEND_API_KEY="${email.RESEND_API_KEY}"\nEMAIL_FROM="${email.EMAIL_FROM}"\n`);
    const next = JSON.stringify(createRequire(resolve("package.json")).resolve("next/package.json"));
    const print = [
      `require("node:module").createRequire(${next})("@next/env").loadEnvConfig(process.cwd(), true);`,
      "process.stdout.write(JSON.stringify([process.env.RESEND_API_KEY, process.env.EMAIL_FROM]));",
    ].join("");
    const shell = source === "the shell" ? email : {};
    const result = spawnSync(process.execPath, [wrapper, "-e", print], {
      cwd: folder,
      env: { ...bare, ...shell },
      encoding: "utf8",
    });
    // Both must be set and empty: a missing variable would be filled from .env.
    expect(result.stdout.trim().split("\n").at(-1)).toBe('["",""]');
  });

  it("starts nothing when the settings are refused", () => {
    envFile({ ...good, DATABASE_URL: db("indietracks") });
    const result = node(wrapper, ...command);
    expect([result.stdout, result.status]).toEqual(["", 1]);
    expect(result.stderr).toContain("Refused");
  });

  it("says how to create a missing settings file", () => {
    const result = node(wrapper, ...command);
    expect([result.stdout, result.status]).toEqual(["", 1]);
    expect(result.stderr).toContain("npm run test:db:setup");
  });
});

describe("setup-test-env", () => {
  const setup = resolve("scripts/setup-test-env.mjs");
  const written = () => readFileSync(join(folder, ".env.test.local"), "utf8");
  const devEnv = (url: string) => writeFileSync(join(folder, ".env"), `DATABASE_URL="${url}"\n`);

  it("writes settings the guard accepts, without extra parameters, and only once", () => {
    devEnv(db("indietracks", "localhost", "?schema=public&host=elsewhere"));
    expect(node(setup).status).toBe(0);
    const first = written();
    const env = parseEnv(first);
    expect(checkTestEnv(env)).toBeNull();
    expect(env.DATABASE_URL).toBe(db("indietracks_test", "localhost", "?schema=public"));
    expect(env.DIRECT_URL).toBe(env.DATABASE_URL);
    expect(env.BETTER_AUTH_URL).toBe("http://localhost:3189");
    expect(env.BETTER_AUTH_SECRET!.length).toBeGreaterThanOrEqual(32);
    expect(env.TEST_ACCOUNT_PASSWORD!.length).toBeGreaterThanOrEqual(24);

    const again = node(setup);
    expect(again.status).toBe(0);
    expect(written()).toBe(first);
    expect(again.stdout + again.stderr).not.toMatch(/PASSWORD@/);
  });

  it("says to run npm run setup when .env is missing, and creates nothing", () => {
    const result = node(setup);
    expect(result.status).toBe(1);
    expect(result.stderr.trim()).toBe("Missing .env. Run: npm run setup");
    expect(existsSync(join(folder, ".env.test.local"))).toBe(false);
  });

  it("does not report another read error as a missing file", () => {
    mkdirSync(join(folder, ".env"));
    const result = node(setup);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("EISDIR");
    expect(result.stderr).not.toContain("Missing .env");
  });

  it("refuses a database on another computer", () => {
    devEnv(db("indietracks", "db.abc.supabase.co"));
    const result = node(setup);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Refused");
    expect(result.stderr).not.toContain("supabase.co");
    expect(existsSync(join(folder, ".env.test.local"))).toBe(false);
  });
});

describe("test-accounts", () => {
  it("refuses another database before opening a connection", async () => {
    let connections = 0;
    // Stands in for a database server, so a missing guard shows up as a connection.
    const server = createServer((socket) => {
      connections++;
      socket.destroy();
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const url = db("indietracks", `127.0.0.1:${(server.address() as AddressInfo).port}`).replace(":5432", "");
    const env = { ...bare, ...good, DATABASE_URL: url, DIRECT_URL: url, TEST_ACCOUNT_PASSWORD: "PASSWORD" };
    const script = ["--import", "tsx", "scripts/test-accounts.ts"];
    const stderr = await new Promise<string>((done) =>
      execFile(process.execPath, script, { env }, (_error, _stdout, output) => done(output)),
    );
    server.close();
    expect(connections).toBe(0);
    expect(stderr).toContain("Refused");
  }, 30_000);
});
