import { prisma } from "@/lib/db";
import type { AccessGrantDeliveryChannel, Prisma } from "@prisma/client";

export interface CreateAccessGrantInput {
  workspaceId: string;
  userId: string;
  subscriptionId: string;
  issuedByUserId?: string | null;
  deliveryChannel: AccessGrantDeliveryChannel;
  loginSent?: boolean;
  passwordSent?: boolean;
  payload?: Record<string, unknown> | null;
}

export async function createAccessGrant(
  input: CreateAccessGrantInput,
  tx: Prisma.TransactionClient = prisma,
) {
  return tx.accessGrant.create({
    data: {
      workspaceId: input.workspaceId,
      userId: input.userId,
      subscriptionId: input.subscriptionId,
      issuedByUserId: input.issuedByUserId ?? null,
      deliveryChannel: input.deliveryChannel,
      loginSent: input.loginSent ?? false,
      passwordSent: input.passwordSent ?? false,
      payload: (input.payload ?? undefined) as Prisma.InputJsonValue | undefined,
    },
  });
}

export async function revokeAccessGrant(id: string) {
  return prisma.accessGrant.update({
    where: { id },
    data: { revokedAt: new Date() },
  });
}
