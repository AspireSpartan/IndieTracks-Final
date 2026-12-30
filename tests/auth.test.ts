import { inspect } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The real `auth`, with Better Auth's in-memory database and no email going out.
type Row = Record<string, unknown>;

const { env, db, later, sendAuthEmail } = vi.hoisted(() => ({
  env: { BETTER_AUTH_SECRET: "example-secret-for-tests-only-0000000000", BETTER_AUTH_URL: "" },
  db: { user: [] as Row[], session: [] as Row[], account: [] as Row[], verification: [] as Row[] },
  later: [] as (() => unknown)[],
  sendAuthEmail: vi.fn<(kind: "verify" | "reset", user: { id: string; email: string }, url: string) => Promise<void>>(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: (task: () => unknown) => void later.push(task) }));
vi.mock("@/lib/env", () => ({ env }));
vi.mock("@/lib/db", () => ({
  prisma: {
    user: { findUnique: async ({ where }: { where: { id: string } }) => db.user.find((u) => u.id === where.id) },
    verification: {
      deleteMany: async ({ where }: { where: Row }) => {
        const kept = db.verification.filter((row) => !Object.entries(where).every(([key, value]) => row[key] === value));
        db.verification.splice(0, db.verification.length, ...kept);
      },
    },
  },
}));
vi.mock("@/lib/auth-emails", () => ({ sendAuthEmail }));
vi.mock("better-auth/adapters/prisma", async () => {
  const { memoryAdapter } = await import("better-auth/adapters/memory");
  return { prismaAdapter: () => memoryAdapter(db) };
});

// The first load of Better Auth takes seconds, and over 20 on a busy machine; password
// hashing slows the tests the same way. Vitest's 10 and 5 second limits are too short.
vi.setConfig({ hookTimeout: 90_000, testTimeout: 30_000 });

const LOCAL = "http://localhost:3000";
const ONLINE = "https://music.your-domain.example"; // Not this computer and no Resend settings: delivery is off.
const EMAIL = "ana@your-domain.example";
const UNKNOWN = "nobody@your-domain.example";
const PASSWORD = "example-password-1";
const NEW_PASSWORD = "example-password-2";
const HOUR = 3_600_000;

let auth: typeof import("@/lib/auth").auth;
let logged: unknown[][];

async function start(url = LOCAL) {
  env.BETTER_AUTH_URL = url;
  vi.resetModules();
  ({ auth } = await import("@/lib/auth"));
}

beforeEach(async () => {
  for (const table of Object.values(db)) table.length = 0;
  later.length = 0;
  sendAuthEmail.mockReset().mockResolvedValue(undefined);
  logged = [];
  for (const method of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, method).mockImplementation((...args) => void logged.push(args));
  }
  await start();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const get = (url: string, cookie = "") => auth.handler(new Request(url, { headers: { cookie } }));

const post = (path: string, body: object, cookie = "") =>
  auth.handler(
    new Request(`${env.BETTER_AUTH_URL}/api/auth${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: env.BETTER_AUTH_URL, cookie },
      body: JSON.stringify(body),
    }),
  );

const cookieOf = (response: Response) => response.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");

/** Runs what `after` collected, the way Next.js does once the response is out. */
async function runLater() {
  for (const task of later.splice(0)) await task();
}

async function signUp(email = EMAIL) {
  const response = await post("/sign-up/email", { name: "Ana", email, password: PASSWORD });
  expect(response.status).toBe(200);
  await runLater();
  return cookieOf(response);
}

const signIn = (password: string) => post("/sign-in/email", { email: EMAIL, password });
const session = async (cookie: string) => (await get(`${env.BETTER_AUTH_URL}/api/auth/get-session`, cookie)).json();
const lastLink = () => sendAuthEmail.mock.calls.at(-1)![2];
const answer = async (response: Response) => ({ status: response.status, body: await response.json() });

async function askForReset(email = EMAIL) {
  const response = await post("/request-password-reset", { email, redirectTo: "/reset-password" });
  await runLater();
  return response;
}

/** Follows the emailed link and returns the token the reset page receives. */
async function resetToken() {
  await askForReset();
  const response = await get(lastLink());
  const target = new URL(response.headers.get("location")!, LOCAL);
  expect(target.pathname).toBe("/reset-password");
  return target.searchParams.get("token")!;
}

const reset = (token: string, newPassword = NEW_PASSWORD) => post("/reset-password", { token, newPassword });

describe("verifying an email address", () => {
  it("sends one verification email at sign-up and signs the person in", async () => {
    const cookie = await signUp();
    expect(sendAuthEmail.mock.calls).toEqual([
      ["verify", expect.objectContaining({ id: db.user[0].id, email: EMAIL }), expect.stringContaining(`${LOCAL}/api/auth/verify-email?token=`)],
    ]);
    expect((await session(cookie)).user).toMatchObject({ email: EMAIL, emailVerified: false });
  });

  it("answers a sign-up before the email is sent", async () => {
    const response = await post("/sign-up/email", { name: "Ana", email: EMAIL, password: PASSWORD });
    expect(response.status).toBe(200);
    expect(sendAuthEmail).not.toHaveBeenCalled();
    expect(later).toHaveLength(1);
  });

  it("marks the address verified when the link is followed, and signs nobody in", async () => {
    await signUp();
    const sessions = db.session.length;

    const response = await get(lastLink());
    expect(response.status).toBe(302);
    expect(db.user[0].emailVerified).toBe(true);
    expect(cookieOf(response)).toBe("");
    expect(db.session).toHaveLength(sessions);
  });

  it("keeps a link working for 24 hours, and no longer", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    await signUp();
    const link = `${lastLink().split("&callbackURL=")[0]}&callbackURL=%2Fverify-email`;

    vi.setSystemTime(Date.now() + 24 * HOUR + 1000);
    const late = await get(link);
    expect(late.headers.get("location")).toBe("/verify-email?error=TOKEN_EXPIRED");
    expect(db.user[0].emailVerified).toBe(false);

    vi.setSystemTime(Date.now() - 2000);
    await get(link);
    expect(db.user[0].emailVerified).toBe(true);
  });

  it("sends a made-up link to the callback with an error", async () => {
    const response = await get(`${LOCAL}/api/auth/verify-email?token=example-made-up&callbackURL=%2Fverify-email`);
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/verify-email?error=INVALID_TOKEN");
  });

  it("answers a signed-out request for a new link alike for every address, before any email is sent", async () => {
    await signUp();
    await signUp("vera@your-domain.example");
    await get(lastLink());
    sendAuthEmail.mockClear();

    const answers = [];
    for (const email of [EMAIL, UNKNOWN, "vera@your-domain.example"]) {
      answers.push(await answer(await post("/send-verification-email", { email })));
    }
    expect(answers[0]).toEqual({ status: 200, body: { status: true } });
    expect(answers[1]).toEqual(answers[0]);
    expect(answers[2]).toEqual(answers[0]);

    expect(sendAuthEmail).not.toHaveBeenCalled();
    await runLater();
    expect(sendAuthEmail.mock.calls.map(([kind, user]) => [kind, user.email])).toEqual([["verify", EMAIL]]);
  });
});

describe("resetting a password", () => {
  it("answers alike for every address, before any email is sent", async () => {
    await signUp();
    await signUp("vera@your-domain.example");
    await get(lastLink());
    sendAuthEmail.mockClear();

    const answers = [];
    for (const email of [EMAIL, UNKNOWN, "vera@your-domain.example"]) {
      answers.push(await answer(await post("/request-password-reset", { email, redirectTo: "/reset-password" })));
    }
    expect(answers[0].status).toBe(200);
    expect(answers[1]).toEqual(answers[0]);
    expect(answers[2]).toEqual(answers[0]);

    expect(sendAuthEmail).not.toHaveBeenCalled();
    await runLater();
    expect(sendAuthEmail.mock.calls.map(([kind, user]) => [kind, user.email])).toEqual([
      ["reset", EMAIL],
      ["reset", "vera@your-domain.example"],
    ]);
  });

  it("changes the password once", async () => {
    await signUp();
    const token = await resetToken();

    expect((await reset(token)).status).toBe(200);
    expect((await signIn(PASSWORD)).status).toBe(401);
    expect((await signIn(NEW_PASSWORD)).status).toBe(200);

    const again = await answer(await reset(token, "example-password-3"));
    expect(again).toMatchObject({ status: 400, body: { code: "INVALID_TOKEN" } });
    expect((await signIn(NEW_PASSWORD)).status).toBe(200);
  });

  it("signs the account out everywhere", async () => {
    const first = await signUp();
    const second = cookieOf(await signIn(PASSWORD));
    expect(db.session).toHaveLength(2);

    await reset(await resetToken());
    expect(db.session).toHaveLength(0);
    expect(await session(first)).toBeNull();
    expect(await session(second)).toBeNull();
  });

  it("cancels the account's other reset links, and nothing else", async () => {
    await signUp("vera@your-domain.example");
    await askForReset("vera@your-domain.example");
    const otherAccountLink = lastLink();
    await signUp();
    const older = await resetToken();
    const olderLink = lastLink();
    const newer = await resetToken();
    // The row that counts toward the hourly limit, as auth-emails writes it.
    const limit = { id: "limit", identifier: `email-sent:reset:${db.user[1].id}`, value: "sent", expiresAt: new Date(Date.now() + HOUR) };
    db.verification.push(limit);

    expect((await reset(newer)).status).toBe(200);

    expect(await answer(await reset(older, "example-password-3"))).toMatchObject({ status: 400, body: { code: "INVALID_TOKEN" } });
    expect((await get(olderLink)).headers.get("location")).toContain("/reset-password?error=INVALID_TOKEN");
    expect((await signIn(NEW_PASSWORD)).status).toBe(200);
    expect((await get(otherAccountLink)).headers.get("location")).toContain("/reset-password?token=");
    expect(db.verification).toContainEqual(limit);
  });

  it("answers success when the older links cannot be deleted, and logs nothing private", async () => {
    await signUp();
    const token = await resetToken();
    const { prisma } = await import("@/lib/db");
    const failure = new Error(`database says no: ${EMAIL} ${token} ${lastLink()}`);
    const deleteLinks = vi.spyOn(prisma.verification, "deleteMany").mockRejectedValueOnce(failure);
    logged.length = 0;

    expect((await reset(token)).status).toBe(200);
    expect(deleteLinks).toHaveBeenCalled();
    expect((await signIn(NEW_PASSWORD)).status).toBe(200);
    expect(logged).toEqual([["Could not delete the older password reset links."]]);
  });

  it("refuses a link after 1 hour", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    await signUp();
    const token = await resetToken();
    const link = lastLink();

    vi.setSystemTime(Date.now() + HOUR + 1000);
    expect((await get(link)).headers.get("location")).toContain("/reset-password?error=INVALID_TOKEN");
    expect((await reset(token)).status).toBe(400);
    expect((await signIn(PASSWORD)).status).toBe(200);
  });

  it("refuses a 9 character password and keeps the link usable", async () => {
    await signUp();
    const token = await resetToken();

    expect(await answer(await reset(token, "example-9"))).toMatchObject({ status: 400, body: { code: "PASSWORD_TOO_SHORT" } });
    expect((await reset(token)).status).toBe(200);
  });

  it("lets no suspended account in", async () => {
    await signUp();
    db.user[0].status = "SUSPENDED";
    expect((await reset(await resetToken())).status).toBe(200);

    expect(await answer(await signIn(NEW_PASSWORD))).toMatchObject({ status: 403, body: { message: "This account is suspended." } });
    expect(db.session).toHaveLength(0);
  });

  it("keeps no usable token in the database or the log", async () => {
    await signUp();
    const token = await resetToken();

    expect(db.verification).toHaveLength(1);
    expect(inspect(db.verification)).not.toContain(token);
    expect(inspect(logged, { depth: 5 })).not.toContain(token);
  });
});

describe("when email cannot be delivered", () => {
  beforeEach(() => start(ONLINE));

  it("still signs people up, and sends nothing", async () => {
    const cookie = await signUp();
    expect((await session(cookie)).user.email).toBe(EMAIL);
    expect(later).toHaveLength(0);
    expect(sendAuthEmail).not.toHaveBeenCalled();
  });

  it.each([
    ["/request-password-reset", "RESET_PASSWORD_DISABLED"],
    ["/send-verification-email", "VERIFICATION_EMAIL_NOT_ENABLED"],
  ])("refuses %s alike for every address", async (path, code) => {
    await signUp();
    const known = await answer(await post(path, { email: EMAIL }));
    expect(known).toMatchObject({ status: 400, body: { code } });
    expect(await answer(await post(path, { email: UNKNOWN }))).toEqual(known);

    db.user[0].emailVerified = true;
    expect(await answer(await post(path, { email: EMAIL }))).toEqual(known);

    await runLater();
    expect(sendAuthEmail).not.toHaveBeenCalled();
  });
});
