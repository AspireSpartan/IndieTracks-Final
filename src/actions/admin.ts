"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { canManage } from "@/lib/permissions";
import { requireAdmin } from "@/lib/session";

// Each action checks the admin again, validates its input, and records an AuditLog row
// in the same transaction as the change.

const id = z.string().min(1).max(64);

export async function decideProducer(form: FormData) {
  const admin = await requireAdmin();
  const { userId, decision } = z
    .object({ userId: id, decision: z.enum(["APPROVED", "REJECTED"]) })
    .parse(Object.fromEntries(form));

  const target = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (!canManage(admin, target)) throw new Error("Admin accounts can't be changed here.");

  await prisma.$transaction([
    prisma.producerProfile.update({ where: { userId }, data: { status: decision, decidedAt: new Date() } }),
    prisma.user.update({ where: { id: userId }, data: { role: decision === "APPROVED" ? "PRODUCER" : "LISTENER" } }),
    prisma.auditLog.create({
      data: { actorId: admin.id, action: `producer.${decision.toLowerCase()}`, targetType: "User", targetId: userId },
    }),
  ]);
  revalidatePath("/admin", "layout");
}

export async function setUserStatus(form: FormData) {
  const admin = await requireAdmin();
  const { userId, status } = z
    .object({ userId: id, status: z.enum(["ACTIVE", "SUSPENDED"]) })
    .parse(Object.fromEntries(form));

  const target = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (!canManage(admin, target)) throw new Error("Admin accounts can't be changed here.");

  await prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { status } }),
    // Signs the user out everywhere. Reactivated users sign in again.
    prisma.session.deleteMany({ where: { userId } }),
    prisma.auditLog.create({
      data: { actorId: admin.id, action: `user.${status.toLowerCase()}`, targetType: "User", targetId: userId },
    }),
  ]);
  revalidatePath("/admin", "layout");
}

const trackChanges = {
  feature: { isFeatured: true },
  unfeature: { isFeatured: false },
  remove: { status: "REMOVED", isFeatured: false },
  restore: { status: "PUBLISHED" },
} as const;

export async function changeTrack(form: FormData) {
  const admin = await requireAdmin();
  const { trackId, change } = z
    .object({ trackId: id, change: z.enum(["feature", "unfeature", "remove", "restore"]) })
    .parse(Object.fromEntries(form));

  // An admin moderates published tracks. Drafts stay under the producer's control.
  const allowedFrom = change === "restore" ? "REMOVED" : "PUBLISHED";
  await prisma.$transaction([
    prisma.track.update({ where: { id: trackId, status: allowedFrom }, data: trackChanges[change] }),
    prisma.auditLog.create({
      data: { actorId: admin.id, action: `track.${change}`, targetType: "Track", targetId: trackId },
    }),
  ]);
  revalidatePath("/admin", "layout");
}
