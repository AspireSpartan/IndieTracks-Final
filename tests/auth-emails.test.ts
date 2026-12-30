import { inspect } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sendAuthEmail } from "@/lib/auth-emails";
import { matches } from "./fake-where";

type Row = { id: string; identifier: string; value: string; expiresAt: Date };

const { prisma, tx, sendEmail } = vi.hoisted(() => {
  const tx = { $queryRaw: vi.fn(), verification: { count: vi.fn(), create: vi.fn() } };
  return { tx, prisma: { $transaction: vi.fn() }, sendEmail: vi.fn() };
});
vi.mock("@/lib/db", () => ({ prisma }));
vi.mock("@/lib/email", () => ({ sendEmail }));
vi.mock("server-only", () => ({}));

const URL_VERIFY = "http://localhost:3000/api/auth/verify-email?token=example-token";
const URL_RESET = "http://localhost:3000/api/auth/reset-password/example-token";
const ana = { id: "user-ana", email: "ana@your-domain.example", name: "Visit evil.example" };
const ben = { id: "user-ben", email: "ben@your-domain.example" };

let rows: Row[];
let steps: string[];
let logged: unknown[][];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-30T12:00:00Z"));
  rows = [];
  steps = [];
  logged = [];
  prisma.$transaction.mockReset().mockImplementation(async (run: (client: typeof tx) => unknown) => {
    steps.push("begin");
    const result = await run(tx);
    steps.push("commit");
    return result;
  });
  tx.$queryRaw.mockReset().mockImplementation(async (sql: TemplateStringsArray, ...values: unknown[]) => {
    steps.push(`${sql.join("?")} [${values.join()}]`);
    return [];
  });
  tx.verification.count.mockReset().mockImplementation(async ({ where }: { where: object }) => {
    steps.push("count");
    return rows.filter((row) => matches(row, where)).length;
  });
  tx.verification.create.mockReset().mockImplementation(async ({ data }: { data: Row }) => {
    steps.push("create");
    rows.push(data);
    return data;
  });
  sendEmail.mockReset().mockImplementation(async () => void steps.push("send"));
  for (const method of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, method).mockImplementation((...args) => void logged.push(args));
  }
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const HOUR = 3_600_000;

describe("sendAuthEmail", () => {
  it("sends the verification link and says it lasts 24 hours", async () => {
    await sendAuthEmail("verify", ana, URL_VERIFY);
    expect(sendEmail.mock.calls).toEqual([
      [
        {
          to: ana.email,
          subject: "Confirm your email address for IndieTracks",
          text: `${URL_VERIFY}\n\nIt works for 24 hours. If you did not create this account, ignore this email.`,
        },
      ],
    ]);
  });

  it("sends the reset link and says it works once, for 1 hour", async () => {
    await sendAuthEmail("reset", ana, URL_RESET);
    expect(sendEmail.mock.calls).toEqual([
      [
        {
          to: ana.email,
          subject: "Reset your IndieTracks password",
          text: `${URL_RESET}\n\nIt works once, for 1 hour. If you did not ask for this, ignore this email. Your password stays the same.`,
        },
      ],
    ]);
  });

  it("counts and records under the user's row lock, and sends after the transaction", async () => {
    await sendAuthEmail("verify", ana, URL_VERIFY);
    expect(steps).toEqual([
      "begin",
      'SELECT 1 FROM "User" WHERE "id" = ? FOR NO KEY UPDATE [user-ana]',
      "count",
      "create",
      "commit",
      "send",
    ]);
  });

  it("records each send for an hour, without the link or the address", async () => {
    await sendAuthEmail("reset", ana, URL_RESET);
    expect(rows).toEqual([
      {
        id: expect.any(String),
        identifier: "email-sent:reset:user-ana",
        value: "sent",
        expiresAt: new Date(Date.now() + HOUR),
      },
    ]);
  });

  it("sends at most 3 of a kind per account in an hour", async () => {
    for (let i = 0; i < 4; i++) await sendAuthEmail("verify", ana, URL_VERIFY);
    expect(sendEmail).toHaveBeenCalledTimes(3);
    expect(rows).toHaveLength(3);

    await sendAuthEmail("reset", ana, URL_RESET);
    await sendAuthEmail("verify", ben, URL_VERIFY);
    expect(sendEmail).toHaveBeenCalledTimes(5);
  });

  it("sends again once the hour is over", async () => {
    for (let i = 0; i < 3; i++) await sendAuthEmail("verify", ana, URL_VERIFY);

    vi.setSystemTime(Date.now() + HOUR - 1);
    await sendAuthEmail("verify", ana, URL_VERIFY);
    expect(sendEmail).toHaveBeenCalledTimes(3);

    vi.setSystemTime(Date.now() + 1);
    await sendAuthEmail("verify", ana, URL_VERIFY);
    expect(sendEmail).toHaveBeenCalledTimes(4);
  });

  it.each([
    ["sending", () => sendEmail.mockRejectedValue(new Error("Resend refused the email with status 500"))],
    ["the database", () => prisma.$transaction.mockRejectedValue(new Error("Connection refused"))],
  ])("never throws when %s fails, and logs no link and no address", async (_, fail) => {
    fail();
    await expect(sendAuthEmail("reset", ana, URL_RESET)).resolves.toBeUndefined();
    expect(logged).toHaveLength(1);
    const line = inspect(logged, { depth: 5 });
    expect(line).toContain("reset email");
    expect(line).not.toContain("example-token");
    expect(line).not.toContain(ana.email);
  });
});
