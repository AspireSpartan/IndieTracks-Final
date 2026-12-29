// Makes an existing account an admin: npm run admin:promote -- you@example.com
// This is the only way to create an admin. There is no web route or shared code for it.
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

const email = process.argv[2]?.trim().toLowerCase();
if (!email) {
  console.error("Usage: npm run admin:promote -- you@example.com");
  process.exit(1);
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
const user = await prisma.user.findUnique({ where: { email } });
if (user) {
  await prisma.$transaction([
    prisma.user.update({ where: { email }, data: { role: "ADMIN" } }),
    prisma.auditLog.create({ data: { action: "user.promoted_to_admin", targetType: "User", targetId: user.id } }),
  ]);
  console.log("Done. That account is now an admin.");
} else {
  console.error("No account uses that email. Register on the site first, then run this again.");
  process.exitCode = 1;
}
await prisma.$disconnect();
