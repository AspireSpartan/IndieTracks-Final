import "server-only";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError } from "better-auth/api";
import { after } from "next/server";
import { sendAuthEmail } from "./auth-emails";
import { prisma } from "./db";
import { emailDelivery } from "./email";
import { env } from "./env";

// Without a way to deliver email the send functions are left out, and Better Auth then
// refuses both requests before it looks up the account, the same for every address.
const sendsEmail = emailDelivery() !== "off";

// The send functions use `after`, so how long a response takes does not show whether
// an account exists.
export const auth = betterAuth({
  appName: "IndieTracks",
  secret: env.BETTER_AUTH_SECRET,
  baseURL: env.BETTER_AUTH_URL,
  database: prismaAdapter(prisma, { provider: "postgresql" }),
  // Counted in the database, so every server shares the limits and a restart keeps them.
  // `enabled` repeats the default, so tests can switch the limits on.
  rateLimit: {
    enabled: process.env.NODE_ENV === "production",
    storage: "database",
    // A counted path is saved as the row's key, and the emailed reset link has its token in
    // the path. So opening it is not counted; asking for it and using it still are.
    customRules: { "/reset-password/*": false },
  },
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 10,
    revokeSessionsOnPasswordReset: true,
    resetPasswordTokenExpiresIn: 3600,
    // Older unused links stop working too. A reset row's value is the user's id; the rows
    // that count sent emails hold "sent", so the hourly limit stays.
    onPasswordReset: async ({ user }) => {
      // The password has already changed here, so a failure must not answer as if it had not.
      // The older links then work until they expire. The error is not logged: it is raw
      // database text.
      try {
        await prisma.verification.deleteMany({ where: { value: user.id } });
      } catch {
        console.error("Could not delete the older password reset links.");
      }
    },
    ...(sendsEmail && {
      sendResetPassword: async ({ user, url }) => after(() => sendAuthEmail("reset", user, url)),
    }),
  },
  // No requireEmailVerification and no autoSignInAfterVerification: unverified people
  // may log in, and following a link signs nobody in.
  ...(sendsEmail && {
    emailVerification: {
      sendOnSignUp: true,
      expiresIn: 86400,
      sendVerificationEmail: async ({ user, url }) => after(() => sendAuthEmail("verify", user, url)),
    },
  }),
  // Hashed, so a leaked table holds no working reset link.
  verification: { storeIdentifier: "hashed" },
  user: {
    additionalFields: {
      // input: false means no request can set these, so nobody can sign up as an admin.
      role: { type: "string", input: false, defaultValue: "LISTENER" },
      status: { type: "string", input: false, defaultValue: "ACTIVE" },
    },
  },
  databaseHooks: {
    session: {
      create: {
        before: async (session) => {
          const user = await prisma.user.findUnique({ where: { id: session.userId }, select: { status: true } });
          if (user?.status === "SUSPENDED") {
            throw new APIError("FORBIDDEN", { message: "This account is suspended." });
          }
        },
      },
    },
  },
});
