"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { canManage } from "@/lib/permissions";
import { LINKS, type LinkName } from "@/lib/profile-rules";
import { requireAdmin } from "@/lib/session";
import { deleteFile } from "@/lib/storage";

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

export async function moderateAlbum(form: FormData) {
  const admin = await requireAdmin();
  const { albumId, change } = z
    .object({ albumId: id, change: z.enum(["remove", "restore"]) })
    .parse(Object.fromEntries(form));

  // Only a published album can be removed and only a removed one restored. Drafts stay with the producer.
  const [allowedFrom, to] = change === "remove" ? (["PUBLISHED", "REMOVED"] as const) : (["REMOVED", "PUBLISHED"] as const);
  await prisma.$transaction([
    prisma.album.update({ where: { id: albumId, status: allowedFrom }, data: { status: to } }),
    prisma.auditLog.create({
      data: { actorId: admin.id, action: `album.${change}`, targetType: "Album", targetId: albumId },
    }),
  ]);
  revalidatePath("/admin", "layout");
}

/** Empties what a producer wrote on their public profile, and the picture. The name, status and tracks stay. */
export async function clearProfile(form: FormData) {
  const admin = await requireAdmin();
  const { userId } = z.object({ userId: id }).parse(Object.fromEntries(form));

  const target = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (!canManage(admin, target)) throw new Error("Admin accounts can't be changed here.");

  const links = Object.fromEntries(LINKS.map(({ name }) => [name, null])) as Record<LinkName, null>;
  const picturePath = await prisma.$transaction(async (tx) => {
    const where = { userId };
    // This write comes first: it locks the profile, so the path read next is the one cleared.
    await tx.producerProfile.update({ where, data: { updatedAt: new Date() } });
    const profile = await tx.producerProfile.findUnique({ where, select: { picturePath: true } });
    await tx.producerProfile.update({
      where,
      data: { bio: null, city: null, country: null, picturePath: null, roles: [], ...links },
    });
    await tx.auditLog.create({
      data: { actorId: admin.id, action: "profile.clear", targetType: "User", targetId: userId },
    });
    return profile?.picturePath;
  });
  // Only now that the change is committed.
  if (picturePath) await deleteFile(picturePath);
  revalidatePath("/admin", "layout");
  revalidatePath("/studio", "layout");
  revalidatePath("/(listener)", "layout");
}
