import { prisma } from "@/lib/db";
import { createAccessGrant } from "@/services/access-grants";
import { getWorkspaceAccessState } from "@/services/subscriptions";
import type { AccessGrantDeliveryChannel, Prisma, PrismaClient, UserRole } from "@prisma/client";

type UserAccessDbClient = PrismaClient | Prisma.TransactionClient;

export type ManagedWorkspaceUser = {
  id: string;
  email: string;
  name: string;
  role: Exclude<UserRole, "SUPER_ADMIN">;
  isActive: boolean;
  createdAt: Date;
  workspaceId: string;
};

export interface GrantUserPanelAccessInput {
  userId: string;
  issuedByUserId?: string | null;
  deliveryChannel?: AccessGrantDeliveryChannel;
  loginSent?: boolean;
  passwordSent?: boolean;
  payload?: Record<string, unknown> | null;
}

export interface RevokeUserPanelAccessInput {
  userId: string;
}

function userAccessNotSupported() {
  const err = new Error("USER_ACCESS_NOT_SUPPORTED");
  (err as any).code = "USER_ACCESS_NOT_SUPPORTED";
  return err;
}

async function getManagedUser(userId: string, db: UserAccessDbClient): Promise<ManagedWorkspaceUser> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      isActive: true,
      createdAt: true,
      workspaceId: true,
    },
  });

  if (!user) {
    const err = new Error("USER_NOT_FOUND");
    (err as any).code = "USER_NOT_FOUND";
    throw err;
  }

  if (user.role === "SUPER_ADMIN" || !user.workspaceId) {
    throw userAccessNotSupported();
  }

  return {
    ...user,
    role: user.role as Exclude<UserRole, "SUPER_ADMIN">,
    workspaceId: user.workspaceId as string,
  };
}

export async function grantUserPanelAccess(
  input: GrantUserPanelAccessInput,
  db: UserAccessDbClient = prisma,
) {
  const user = await getManagedUser(input.userId, db);
  const workspaceId = user.workspaceId;
  const accessState = await getWorkspaceAccessState(workspaceId, new Date(), db);

  if (!accessState.ok || !accessState.subscription) {
    const err = new Error(accessState.reason);
    (err as any).code = "SUBSCRIPTION_REQUIRED";
    (err as any).details = accessState;
    throw err;
  }

  const updatedUser = await db.user.update({
    where: { id: user.id },
    data: {
      isActive: true,
    },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      isActive: true,
      createdAt: true,
      workspaceId: true,
    },
  });

  const grant = await createAccessGrant(
    {
      workspaceId,
      userId: user.id,
      subscriptionId: accessState.subscription.id,
      issuedByUserId: input.issuedByUserId ?? null,
      deliveryChannel: input.deliveryChannel ?? "MANUAL",
      loginSent: input.loginSent ?? false,
      passwordSent: input.passwordSent ?? false,
      payload: input.payload ?? {
        issuedFor: "SUPER_ADMIN_PANEL",
      },
    },
    db,
  );

  return {
    user: updatedUser,
    subscription: accessState.subscription,
    accessGrant: grant,
  };
}

export async function revokeUserPanelAccess(
  input: RevokeUserPanelAccessInput,
  db: UserAccessDbClient = prisma,
) {
  const user = await getManagedUser(input.userId, db);
  const revokedAt = new Date();

  const revokeResult = await db.accessGrant.updateMany({
    where: {
      userId: user.id,
      revokedAt: null,
    },
    data: {
      revokedAt,
    },
  });

  const updatedUser = await db.user.update({
    where: { id: user.id },
    data: {
      isActive: false,
    },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      isActive: true,
      createdAt: true,
      workspaceId: true,
    },
  });

  return {
    user: updatedUser,
    revokedAccessGrantCount: revokeResult.count,
  };
}

export async function setUserPanelAccess(
  userId: string,
  isActive: boolean,
  options: Omit<GrantUserPanelAccessInput, "userId"> = {},
  db: UserAccessDbClient = prisma,
) {
  if (isActive) {
    return grantUserPanelAccess(
      {
        userId,
        ...options,
      },
      db,
    );
  }

  return revokeUserPanelAccess({ userId }, db);
}
