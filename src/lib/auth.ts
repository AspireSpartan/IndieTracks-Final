import "server-only";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError } from "better-auth/api";
import { prisma } from "./db";
import { env } from "./env";

export const auth = betterAuth({
  appName: "IndieTracks",
  secret: env.BETTER_AUTH_SECRET,
  baseURL: env.BETTER_AUTH_URL,
  database: prismaAdapter(prisma, { provider: "postgresql" }),
  emailAndPassword: { enabled: true, minPasswordLength: 10 },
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
