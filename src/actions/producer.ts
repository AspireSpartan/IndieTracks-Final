"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { canApplyAsProducer } from "@/lib/permissions";
import { requireViewer } from "@/lib/session";

const application = z.object({
  artistName: z.string().trim().min(2).max(60),
  bio: z.string().trim().max(500).optional(),
});

/** Starts, or restarts after a rejection, a producer application. An admin decides it. */
export async function applyAsProducer(input: z.input<typeof application>): Promise<{ error?: string }> {
  const viewer = await requireViewer();
  if (!canApplyAsProducer(viewer)) return { error: "Admin accounts can't apply. Use a separate account to publish." };
  const parsed = application.safeParse(input);
  if (!parsed.success) return { error: "Enter an artist name between 2 and 60 characters." };

  const current = viewer.producerProfile?.status;
  if (current === "PENDING" || current === "APPROVED") return { error: "You have already applied." };

  await prisma.producerProfile.upsert({
    where: { userId: viewer.id },
    create: { ...parsed.data, userId: viewer.id },
    update: { ...parsed.data, status: "PENDING", decidedAt: null },
  });
  revalidatePath("/studio");
  return {};
}
