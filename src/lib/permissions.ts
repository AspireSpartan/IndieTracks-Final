// The access rules in one place, with no database or framework code, so they are easy to test.
import type { AccountStatus, ProducerStatus, Role } from "@/generated/prisma/enums";

export type Viewer = {
  id: string;
  role: Role;
  status: AccountStatus;
  emailVerified: boolean;
  producerProfile: { status: ProducerStatus } | null;
};

export const isAdmin = (viewer: Viewer | null) => viewer?.status === "ACTIVE" && viewer.role === "ADMIN";

export const canPublish = (viewer: Viewer | null) =>
  viewer?.status === "ACTIVE" && viewer.role === "PRODUCER" && viewer.producerProfile?.status === "APPROVED";

/** Uploading a file and publishing a track or album also need a verified email. */
export const canUpload = (viewer: Viewer | null) => canPublish(viewer) && viewer?.emailVerified === true;

export const VERIFY_FIRST = "Verify your email address first. Open Studio to get a new link.";

/** Publishing and administering need separate accounts, so admins can't apply. */
export const canApplyAsProducer = (viewer: Viewer | null) => viewer?.status === "ACTIVE" && viewer.role !== "ADMIN";

/** Admin accounts can't be suspended or changed from the web, so an admin can't lock everyone out. */
export const canManage = (actor: Viewer | null, target: { id: string; role: Role }) =>
  isAdmin(actor) && target.role !== "ADMIN" && actor?.id !== target.id;
