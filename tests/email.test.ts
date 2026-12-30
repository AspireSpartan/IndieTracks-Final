import { inspect } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emailDelivery, sendEmail } from "@/lib/email";

const env = vi.hoisted(() => ({}) as { BETTER_AUTH_URL: string; RESEND_API_KEY?: string; EMAIL_FROM?: string });
vi.mock("@/lib/env", () => ({ env }));
vi.mock("server-only", () => ({}));

const KEY = "re_example_key";
const FROM = "IndieTracks <no-reply@your-domain.example>";
const message = {
  to: "listener@your-domain.example",
  subject: "Reset your IndieTracks password",
  text: "http://localhost:3000/reset-password/example-token",
};

const fetched = vi.fn<typeof fetch>();
const METHODS = ["log", "info", "warn", "error", "debug"] as const;
let printed: unknown[][];

beforeEach(() => {
  Object.assign(env, { BETTER_AUTH_URL: "http://localhost:3000", RESEND_API_KEY: undefined, EMAIL_FROM: undefined });
  fetched.mockReset().mockResolvedValue(new Response("{}", { status: 200 }));
  vi.stubGlobal("fetch", fetched);
  vi.stubEnv("NODE_ENV", "development");
  printed = [];
  for (const method of METHODS) vi.spyOn(console, method).mockImplementation((...args) => void printed.push(args));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const configure = () => Object.assign(env, { RESEND_API_KEY: KEY, EMAIL_FROM: FROM });

describe("emailDelivery", () => {
  it.each(["development", "test", "production"])("uses Resend when the key and the sender are set, in %s", (mode) => {
    vi.stubEnv("NODE_ENV", mode);
    configure();
    env.BETTER_AUTH_URL = "https://your-domain.example";
    expect(emailDelivery()).toBe("resend");
  });

  it.each(["http://localhost:3000", "http://127.0.0.1:3189", "http://[::1]:3000"])(
    "prints to the console outside production on %s",
    (url) => {
      env.BETTER_AUTH_URL = url;
      expect(emailDelivery()).toBe("console");
    },
  );

  it("treats empty settings as not set", () => {
    Object.assign(env, { RESEND_API_KEY: "", EMAIL_FROM: "" });
    expect(emailDelivery()).toBe("console");
  });

  it.each(["http://localhost:3000", "http://127.0.0.1:3000", "http://[::1]:3000"])(
    "is off in production, also on %s",
    (url) => {
      vi.stubEnv("NODE_ENV", "production");
      env.BETTER_AUTH_URL = url;
      expect(emailDelivery()).toBe("off");
    },
  );

  it.each(["https://your-domain.example", "http://192.168.1.20:3000", "http://localhost.your-domain.example:3000"])(
    "is off in development on %s",
    (url) => {
      env.BETTER_AUTH_URL = url;
      expect(emailDelivery()).toBe("off");
    },
  );
});

describe("sendEmail", () => {
  it("posts the email to Resend once", async () => {
    configure();
    await sendEmail(message);

    expect(fetched).toHaveBeenCalledTimes(1);
    const [url, init] = fetched.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init?.method).toBe("POST");
    expect(init?.headers).toEqual({
      Authorization: `Bearer ${KEY}`,
      "Content-Type": "application/json",
      "User-Agent": "IndieTracks",
    });
    expect(JSON.parse(init?.body as string)).toEqual({ from: FROM, ...message });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(printed).toEqual([]);
  });

  it("gives Resend ten seconds", async () => {
    configure();
    const timeout = vi.spyOn(AbortSignal, "timeout");
    await sendEmail(message);
    expect(timeout).toHaveBeenCalledWith(10_000);
    expect(fetched.mock.calls[0][1]?.signal).toBe(timeout.mock.results[0].value);
  });

  // The error may reach a log, so nothing in it, its cause included, may hold the link, the address or the key.
  const failure = async () => {
    const error = await sendEmail(message).then(
      () => expect.unreachable("the email was reported as sent"),
      (reason: Error) => reason,
    );
    const shown = inspect(error, { depth: 10 });
    for (const secret of [message.text, message.to, KEY, "example-token"]) expect(shown).not.toContain(secret);
    expect(printed).toEqual([]);
    return error;
  };

  it("throws with only the status when Resend refuses, without a second try", async () => {
    configure();
    fetched.mockResolvedValue(new Response(`${KEY} ${message.to} ${message.text}`, { status: 422 }));
    expect((await failure()).message).toBe("Resend refused the email with status 422");
    expect(fetched).toHaveBeenCalledTimes(1);
  });

  it("throws its own error when Resend cannot be reached", async () => {
    configure();
    fetched.mockRejectedValue(new TypeError(`"Bearer ${KEY}" is invalid: ${message.to} ${message.text}`));
    expect((await failure()).message).toBe("Resend could not be reached");
    expect(fetched).toHaveBeenCalledTimes(1);
  });

  it("throws, sends nothing and logs nothing when email is off", async () => {
    vi.stubEnv("NODE_ENV", "production");
    expect((await failure()).message).toBe("Sending email is not set up");
    expect(fetched).not.toHaveBeenCalled();
  });

  it("prints the address, subject and text, and sends nothing, on the console", async () => {
    await sendEmail(message);
    const output = printed.flat().join("\n");
    for (const part of [message.to, message.subject, message.text]) expect(output).toContain(part);
    expect(fetched).not.toHaveBeenCalled();
  });
});

describe("the email settings", () => {
  const load = (email: Record<string, string | undefined>) => {
    vi.resetModules();
    const settings = {
      DATABASE_URL: "postgresql://app:PASSWORD@localhost:5432/indietracks_test",
      BETTER_AUTH_SECRET: "example".repeat(5),
      BETTER_AUTH_URL: "http://localhost:3000",
      STORAGE_DRIVER: "local",
      RESEND_API_KEY: "",
      EMAIL_FROM: "",
      ...email,
    };
    for (const [name, value] of Object.entries(settings)) vi.stubEnv(name, value);
    return vi.importActual<typeof import("@/lib/env")>("@/lib/env");
  };

  it("accepts both settings, and passes them on", async () => {
    const { env: loaded } = await load({ RESEND_API_KEY: KEY, EMAIL_FROM: FROM });
    expect([loaded.RESEND_API_KEY, loaded.EMAIL_FROM]).toEqual([KEY, FROM]);
  });

  it("accepts neither, empty or missing", async () => {
    await expect(load({})).resolves.toBeDefined();
  });

  it.each([{ RESEND_API_KEY: KEY }, { EMAIL_FROM: FROM }])("refuses only %o", async (one) => {
    await expect(load(one)).rejects.toThrow("Sending email needs both RESEND_API_KEY and EMAIL_FROM");
  });
});
