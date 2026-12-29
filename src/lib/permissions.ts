// The access rules in one place, with no database or framework code, so they are easy to test.
import type { AccountStatus, ProducerStatus, Role } from "@/generated/prisma/enums";

export type Viewer = {
  id: string;
  role: Role;
  status: AccountStatus;
  producerProfile: { status: ProducerStatus } | null;
};

export const isAdmin = (viewer: Viewer | null) => viewer?.status === "ACTIVE" && viewer.role === "ADMIN";

export const canPublish = (viewer: Viewer | null) =>
  viewer?.status === "ACTIVE" && viewer.role === "PRODUCER" && viewer.producerProfile?.status === "APPROVED";

/** Publishing and administering need separate accounts, so admins can't apply. */
export const canApplyAsProducer = (viewer: Viewer | null) => viewer?.status === "ACTIVE" && viewer.role !== "ADMIN";

/** Admin accounts can't be suspended or changed from the web, so an admin can't lock everyone out. */
export const canManage = (actor: Viewer | null, target: { id: string; role: Role }) =>
  isAdmin(actor) && target.role !== "ADMIN" && actor?.id !== target.id;
