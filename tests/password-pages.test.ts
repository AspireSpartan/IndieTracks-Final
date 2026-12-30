import { existsSync, readdirSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ForgotPasswordPage from "@/app/(account)/forgot-password/page";
import ResetPasswordPage, { metadata as resetMetadata } from "@/app/(account)/reset-password/page";
import AccountLayout from "@/app/(account)/layout";
import AuthLayout from "@/app/(auth)/layout";
import { LoginForm } from "@/components/auth/login-form";
import config from "../next.config";

vi.mock("server-only", () => ({}));
const { redirect, getViewer } = vi.hoisted(() => ({ redirect: vi.fn(), getViewer: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect }));
const { connection } = vi.hoisted(() => ({ connection: vi.fn() }));
vi.mock("next/server", () => ({ connection }));
vi.mock("@/lib/session", () => ({ getViewer }));
const { emailDelivery } = vi.hoisted(() => ({ emailDelivery: vi.fn() }));
vi.mock("@/lib/email", () => ({ emailDelivery }));
vi.mock("@/lib/auth-client", () => ({
  authClient: { requestPasswordReset: vi.fn(), resetPassword: vi.fn(), signIn: { email: vi.fn() } },
}));

const EXPIRED = "This link has expired or was already used.";

const forgot = async () => renderToStaticMarkup(await ForgotPasswordPage());

async function reset(query: Record<string, string | string[]>) {
  return renderToStaticMarkup(await ResetPasswordPage({ searchParams: Promise.resolve(query) }));
}

describe("forgot-password page", () => {
  beforeEach(() => emailDelivery.mockReset().mockReturnValue("console"));

  it("is rendered on each request, so a build never fixes whether email is set up", async () => {
    connection.mockReset();
    await forgot();
    expect(connection.mock.invocationCallOrder[0]).toBeLessThan(emailDelivery.mock.invocationCallOrder[0]);
  });

  it("shows the email form when email can be sent", async () => {
    const html = await forgot();
    expect(html).toContain("Forgot your password?");
    expect(html).toContain('name="email"');
    expect(html).toContain("Send reset link");
  });

  it("shows a message and no form when email is off", async () => {
    emailDelivery.mockReturnValue("off");
    const html = await forgot();
    expect(html).toContain("Password reset is not available yet, because this site has no email set up.");
    expect(html).not.toContain("Send reset link");
    expect(html).not.toContain('name="email"');
  });
});

describe("reset-password page", () => {
  it("shows the new password form when the link has a token", async () => {
    const html = await reset({ token: "x" });
    expect(html).toContain("New password");
    expect(html).toContain('name="newPassword"');
    expect(html).toContain('minLength="10"');
    expect(html).toContain("At least 10 characters.");
    expect(html).not.toContain(EXPIRED);
  });

  it.each([
    ["an error from the link", { error: "INVALID_TOKEN" }],
    ["no token", {}],
    ["a repeated token", { token: ["x", "y"] }],
  ])("shows the expired text and a way back for %s", async (_label, query) => {
    const html = await reset(query);
    expect(html).toContain(EXPIRED);
    expect(html).toContain('href="/forgot-password"');
    expect(html).not.toContain('name="newPassword"');
  });

  it("asks browsers not to send the token in a referrer", () => {
    expect(resetMetadata.referrer).toBe("no-referrer");
  });
});

// A link in an email, or the way on from an expired one, may be opened while signed in.
describe("pages an email leads to", () => {
  it.each(["forgot-password", "reset-password", "verify-email"])("do not send a signed-in person away from /%s", async (route) => {
    const app = new URL("../src/app/", import.meta.url);
    const group = readdirSync(app).find((folder) => existsSync(new URL(`${folder}/${route}/page.tsx`, app)));
    // Imported above, so a cold load cannot run into the test's time limit.
    const Layout = { "(account)": AccountLayout, "(auth)": AuthLayout }[group!]!;
    redirect.mockReset();
    getViewer.mockResolvedValue({ id: "me" });

    await Layout({ children: null });
    expect(redirect).not.toHaveBeenCalled();
  });
});

describe("response headers", () => {
  it("send /reset-password with no referrer, over the site-wide policy", async () => {
    const rules = (await config.headers!()).filter((rule) => ["/:path*", "/reset-password"].includes(rule.source));
    // Next.js: when two matching rules set the same header, the last one wins.
    const policies = rules.flatMap((rule) => rule.headers).filter((header) => header.key === "Referrer-Policy");
    expect(policies[0].value).toBe("strict-origin-when-cross-origin");
    expect(policies.at(-1)!.value).toBe("no-referrer");
  });
});

describe("login form", () => {
  it("links to the forgot-password page", () => {
    const html = renderToStaticMarkup(createElement(LoginForm));
    expect(html).toContain('href="/forgot-password"');
    expect(html).toContain("Forgot your password?");
  });
});
