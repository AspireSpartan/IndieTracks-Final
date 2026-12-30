import { createElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RegisterForm } from "@/components/auth/register-form";
import { ResendVerificationButton } from "@/components/auth/resend-verification-button";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";

// What the forms send and how they answer, without a DOM: a component is called as a
// function, its handler is run, and it is called again to see what it shows.
const { state, signUp, sendVerificationEmail, resetPassword } = vi.hoisted(() => ({
  state: { values: [] as unknown[], next: 0 },
  signUp: vi.fn(),
  sendVerificationEmail: vi.fn(),
  resetPassword: vi.fn(),
}));
vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  useState: (initial: unknown) => {
    const slot = state.next++;
    if (!(slot in state.values)) state.values[slot] = initial;
    return [state.values[slot], (value: unknown) => void (state.values[slot] = value)];
  },
}));
vi.mock("@/actions/producer", () => ({ applyAsProducer: vi.fn() }));
vi.mock("@/lib/auth-client", () => ({ authClient: { signUp: { email: signUp }, sendVerificationEmail, resetPassword } }));

type Props = { children?: ReactNode; [name: string]: unknown };

function call(component: () => ReactElement) {
  state.next = 0;
  return component();
}

/** The handler of the first element that has one. */
function handler(node: ReactNode, name: "onSubmit" | "onClick"): ((event?: unknown) => Promise<void>) | undefined {
  for (const child of [node].flat()) {
    if (typeof child !== "object" || child === null || !("props" in child)) continue;
    const props = child.props as Props;
    const found = (props[name] as (event?: unknown) => Promise<void>) ?? handler(props.children, name);
    if (found) return found;
  }
}

const submitEvent = { preventDefault: () => {}, currentTarget: {} };

beforeEach(() => {
  state.values.length = 0;
  for (const mock of [signUp, sendVerificationEmail, resetPassword]) mock.mockReset().mockResolvedValue({ error: null });
  // Node has no form element to read, so every field reads as the same example text.
  vi.stubGlobal("FormData", class {
    get = () => "example-password-1";
  });
  vi.stubGlobal("window", { location: { assign: vi.fn() } });
});

afterEach(() => vi.unstubAllGlobals());

describe("where an emailed verification link comes back to", () => {
  it("is /verify-email for the link sent at sign-up", async () => {
    await handler(call(RegisterForm), "onSubmit")!(submitEvent);
    expect(signUp).toHaveBeenCalledWith(expect.objectContaining({ callbackURL: "/verify-email" }));
  });

  it("is /verify-email for a link sent again", async () => {
    await handler(call(() => ResendVerificationButton({ email: "ana@example.com" })), "onClick")!();
    expect(sendVerificationEmail).toHaveBeenCalledWith({ email: "ana@example.com", callbackURL: "/verify-email" });
  });
});

describe("a reset link that stopped working while its form was open", () => {
  const form = () => call(() => ResetPasswordForm({ token: "example-token" }));
  const shown = () => renderToStaticMarkup(createElement(() => form()));

  async function submit(error: { code: string; message: string }) {
    resetPassword.mockResolvedValue({ error });
    await handler(form(), "onSubmit")!(submitEvent);
  }

  it("is replaced by the expired text and the way to a new link", async () => {
    await submit({ code: "INVALID_TOKEN", message: "Invalid token" });
    const html = shown();
    expect(html).toContain("This link has expired or was already used.");
    expect(html).toContain('href="/forgot-password"');
    expect(html).not.toContain('name="newPassword"');
    expect(html).not.toContain("Invalid token");
  });

  it("keeps the form for any other error", async () => {
    await submit({ code: "PASSWORD_TOO_SHORT", message: "Password too short" });
    const html = shown();
    expect(html).toContain("Password too short");
    expect(html).toContain('name="newPassword"');
    expect(html).not.toContain("This link has expired");
  });
});
