import "server-only";
import { env } from "@/lib/env";

const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"];

/**
 * How email leaves the app. The console prints live links, so it is only for a
 * server that is not in production and is reached on this computer.
 */
export function emailDelivery(): "resend" | "console" | "off" {
  if (env.RESEND_API_KEY && env.EMAIL_FROM) return "resend";
  const local = LOCAL_HOSTS.includes(new URL(env.BETTER_AUTH_URL).hostname);
  return process.env.NODE_ENV !== "production" && local ? "console" : "off";
}

/** Delivers one plain-text email, or throws. No error holds the text, the address or the key. */
export async function sendEmail({ to, subject, text }: { to: string; subject: string; text: string }): Promise<void> {
  const delivery = emailDelivery();
  if (delivery === "off") throw new Error("Sending email is not set up");
  if (delivery === "console") {
    console.info(`Email to ${to}\nSubject: ${subject}\n\n${text}`);
    return;
  }

  let response: Response;
  try {
    response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
        "User-Agent": "IndieTracks", // Resend refuses a request without one.
      },
      body: JSON.stringify({ from: env.EMAIL_FROM, to, subject, text }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    // Not passed on as the cause: fetch quotes a bad header, key included, in its message.
    throw new Error("Resend could not be reached");
  }
  if (!response.ok) throw new Error(`Resend refused the email with status ${response.status}`);
}
