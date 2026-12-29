import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { auth } from "./auth";
import { prisma } from "./db";
import { canPublish, isAdmin } from "./permissions";

/** The signed-in user, read fresh from the database so role changes and suspensions apply at once. */
export const getViewer = cache(async () => {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return null;
  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    include: { producerProfile: true },
  });
  return user?.status === "ACTIVE" ? user : null;
});

// Call one of these in every protected page and server action. Layout checks alone are not enough.

export async function requireViewer() {
  return (await getViewer()) ?? redirect("/login");
}

export async function requireAdmin() {
  const viewer = await requireViewer();
  if (!isAdmin(viewer)) redirect("/home");
  return viewer;
}

export async function requireProducer() {
  const viewer = await requireViewer();
  if (!canPublish(viewer)) redirect("/studio");
  return viewer;
}
