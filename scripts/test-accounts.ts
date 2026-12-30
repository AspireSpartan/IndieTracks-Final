// Creates or repairs the three standing test accounts in indietracks_test. Safe to run again:
//   npm run test:accounts
import { execFileSync } from "node:child_process";
import { PrismaPg } from "@prisma/adapter-pg";
import { hashPassword } from "better-auth/crypto";
import { PrismaClient } from "../src/generated/prisma/client";
import { checkTestEnv } from "./test-db.mjs";

// Checked here too, so starting this file directly on another database is refused.
const reason = checkTestEnv(process.env);
if (reason) {
  console.error(`Refused: ${reason}`);
  process.exit(1);
}

const password = process.env.TEST_ACCOUNT_PASSWORD;
if (!password) {
  console.error("TEST_ACCOUNT_PASSWORD is not set. Run: npm run test:accounts");
  process.exit(1);
}

const ACCOUNTS = [
  // The listener stands for an account with an unverified email; the producer and the admin have verified ones.
  { id: "sof-listener", email: "sof-listener@example.invalid", name: "SOF-TEST Listener", role: "LISTENER", emailVerified: false },
  { id: "sof-producer", email: "sof-producer@example.invalid", name: "SOF-TEST Producer", role: "PRODUCER", emailVerified: true },
  // No role here: only scripts/promote-admin.ts makes an admin.
  { id: "sof-admin", email: "sof-admin@example.invalid", name: "SOF-TEST Admin", emailVerified: true },
] as const;

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });

for (const { id, ...user } of ACCOUNTS) {
  const data = { ...user, status: "ACTIVE" as const };
  await prisma.user.upsert({ where: { id }, create: { id, ...data }, update: data });
  const credential = { accountId: id, providerId: "credential", userId: id, password: await hashPassword(password) };
  const accountId = `${id}-credential`;
  await prisma.account.upsert({ where: { id: accountId }, create: { id: accountId, ...credential }, update: credential });
}

const profile = { artistName: "SOF-TEST Producer", status: "APPROVED" as const, decidedAt: new Date() };
await prisma.producerProfile.upsert({
  where: { userId: "sof-producer" },
  create: { userId: "sof-producer", ...profile },
  update: profile,
});

// The listener stands for an account that never applied, so a run that applied is undone here.
await prisma.producerProfile.deleteMany({ where: { userId: "sof-listener" } });

const admin = await prisma.user.findUniqueOrThrow({ where: { id: "sof-admin" } });
await prisma.$disconnect();
if (admin.role !== "ADMIN") {
  const promote = ["scripts/test-db.mjs", "--import", "tsx", "scripts/promote-admin.ts", admin.email];
  execFileSync(process.execPath, promote, { stdio: "inherit" });
}

console.log("Test accounts are ready.");
