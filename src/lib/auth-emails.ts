import "server-only";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db";
import { sendEmail } from "@/lib/email";

const PER_HOUR = 3;
const HOUR_MS = 3_600_000;

// The account's name is left out on purpose: a stranger can type anything there.
const EMAILS = {
  verify: {
    subject: "Confirm your email address for IndieTracks",
    note: "It works for 24 hours. If you did not create this account, ignore this email.",
  },
  reset: {
    subject: "Reset your IndieTracks password",
    note: "It works once, for 1 hour. If you did not ask for this, ignore this email. Your password stays the same.",
  },
};

/** Takes one of the account's sends for this hour, or returns false when none is left. */
function takeSend(identifier: string, userId: string): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    // There may be no earlier row to lock, so lock the user's: two requests can't both count 2.
    await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${userId} FOR NO KEY UPDATE`;
    const sent = await tx.verification.count({ where: { identifier, expiresAt: { gt: new Date() } } });
    if (sent >= PER_HOUR) return false;
    await tx.verification.create({
      data: { id: randomUUID(), identifier, value: "sent", expiresAt: new Date(Date.now() + HOUR_MS) },
    });
    return true;
  });
}

/**
 * Emails a verification or reset link, at most 3 of each kind per account per hour.
 * It never throws, so a failure cannot change what the request answers.
 */
export async function sendAuthEmail(
  kind: keyof typeof EMAILS,
  user: { id: string; email: string },
  url: string,
): Promise<void> {
  try {
    if (!(await takeSend(`email-sent:${kind}:${user.id}`, user.id))) return;
    const { subject, note } = EMAILS[kind];
    await sendEmail({ to: user.email, subject, text: `${url}\n\n${note}` });
  } catch (error) {
    // Only the message: it holds no link and no address.
    console.error(`Could not send the ${kind} email: ${error instanceof Error ? error.message : "unknown error"}`);
  }
}
