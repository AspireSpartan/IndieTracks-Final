import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import VerifyEmailPage from "@/app/(account)/verify-email/page";
import { ResendVerificationButton } from "@/components/auth/resend-verification-button";
import { VerifyEmailNotice } from "@/components/auth/verify-email-notice";

vi.mock("server-only", () => ({}));
const { getViewer, emailDelivery } = vi.hoisted(() => ({ getViewer: vi.fn(), emailDelivery: vi.fn() }));
vi.mock("@/lib/session", () => ({ getViewer }));
vi.mock("@/lib/email", () => ({ emailDelivery }));
vi.mock("@/lib/auth-client", () => ({ authClient: { sendVerificationEmail: vi.fn() } }));

const EXPIRED = "This link has expired or is not valid.";
const DONE = "Your email address is verified.";
const CONFIRMED = "If you opened the link from your email, your address is now verified.";
const NOTICE_TITLE = "Verify your email address";
const NO_EMAIL = "This site has no email set up yet, so addresses can&#x27;t be verified.";

const viewer = (emailVerified: boolean) => ({
  id: "me",
  email: "ana@example.com",
  role: "LISTENER",
  status: "ACTIVE",
  emailVerified,
  producerProfile: null,
});

async function page(query: Record<string, string | string[]> = {}) {
  return renderToStaticMarkup(await VerifyEmailPage({ searchParams: Promise.resolve(query) }));
}

describe("verify-email page", () => {
  beforeEach(() => {
    getViewer.mockReset();
    emailDelivery.mockReset().mockReturnValue("console");
  });

  it("tells a verified viewer so, with a way home, also when the link had an error", async () => {
    getViewer.mockResolvedValue(viewer(true));
    const queries: Record<string, string>[] = [{}, { error: "INVALID_TOKEN" }];
    for (const query of queries) {
      const html = await page(query);
      expect(html).toContain(DONE);
      expect(html).toContain('href="/home"');
      expect(html).not.toContain(EXPIRED);
      expect(html).not.toContain(NOTICE_TITLE);
    }
  });

  it("shows an unverified viewer the notice", async () => {
    getViewer.mockResolvedValue(viewer(false));
    const html = await page();
    expect(html).toContain(NOTICE_TITLE);
    expect(html).toContain("Send a new link");
    expect(html).not.toContain(EXPIRED);
    expect(html).not.toContain(DONE);
  });

  it("puts the expired text above the notice for an unverified viewer with an error", async () => {
    getViewer.mockResolvedValue(viewer(false));
    const html = await page({ error: "INVALID_TOKEN" });
    expect(html).toContain(EXPIRED);
    expect(html).toContain(NOTICE_TITLE);
    expect(html.indexOf(EXPIRED)).toBeLessThan(html.indexOf(NOTICE_TITLE));
  });

  it("tells a signed-out visitor the address is verified, with a link to log in", async () => {
    getViewer.mockResolvedValue(null);
    const html = await page();
    expect(html).toContain(CONFIRMED);
    expect(html).toContain('href="/login"');
    expect(html).not.toContain(EXPIRED);
    expect(html).not.toContain("Send a new link");
  });

  it("gives a signed-out visitor with an error the expired text and the way to a new link", async () => {
    getViewer.mockResolvedValue(null);
    const html = await page({ error: "INVALID_TOKEN" });
    expect(html).toContain(EXPIRED);
    expect(html).toContain("Log in and open Studio to get a new link.");
    expect(html).toContain('href="/login"');
    expect(html).not.toContain(CONFIRMED);
  });

  it("keeps one h1 on every state", async () => {
    getViewer.mockResolvedValue(viewer(false));
    expect((await page()).match(/<h1\b/g)).toHaveLength(1);
    getViewer.mockResolvedValue(null);
    expect((await page({ error: "INVALID_TOKEN" })).match(/<h1\b/g)).toHaveLength(1);
  });
});

describe("VerifyEmailNotice", () => {
  beforeEach(() => emailDelivery.mockReset().mockReturnValue("console"));

  it("names the address, explains what works now, and offers a new link", () => {
    const html = renderToStaticMarkup(VerifyEmailNotice({ email: "ana@example.com" }));
    expect(html).toContain(NOTICE_TITLE);
    expect(html).toContain("To verify ana@example.com, open the link in our email or send a new one.");
    expect(html).toContain("You can listen and use your library now. Uploading and publishing need a verified address.");
    expect(html).toContain("Send a new link");
    expect(html).not.toContain("<h2");
    expect(html).not.toContain("<h1");
  });

  it("with email off, drops the first sentence for the no-email text and shows no button", () => {
    emailDelivery.mockReturnValue("off");
    const html = renderToStaticMarkup(VerifyEmailNotice({ email: "ana@example.com" }));
    expect(html).toContain(NO_EMAIL);
    expect(html).toContain("You can listen and use your library now.");
    expect(html).not.toContain("To verify");
    expect(html).not.toContain("Send a new link");
    expect(html).not.toContain("<button");
  });
});

describe("ResendVerificationButton", () => {
  it("offers a button that sends a new link", () => {
    const html = renderToStaticMarkup(createElement(ResendVerificationButton, { email: "ana@example.com" }));
    expect(html).toContain("Send a new link");
    expect(html).toContain("<button");
    expect(html).not.toContain('role="status"');
    expect(html).not.toContain('role="alert"');
  });
});
