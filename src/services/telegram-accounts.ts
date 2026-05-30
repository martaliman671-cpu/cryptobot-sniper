import { prisma } from "@/lib/db";
import type { Prisma } from "@prisma/client";

export interface UpsertTelegramAccountInput {
  telegramUserId: string;
  username?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  workspaceId?: string | null;
  userId?: string | null;
}

export async function upsertTelegramAccount(
  input: UpsertTelegramAccountInput,
  tx: Prisma.TransactionClient = prisma,
) {
  return tx.telegramAccount.upsert({
    where: { telegramUserId: input.telegramUserId },
    update: {
      username: input.username ?? null,
      firstName: input.firstName ?? null,
      lastName: input.lastName ?? null,
      ...(input.workspaceId !== undefined ? { workspaceId: input.workspaceId } : {}),
      ...(input.userId !== undefined ? { userId: input.userId } : {}),
    },
    create: {
      telegramUserId: input.telegramUserId,
      username: input.username ?? null,
      firstName: input.firstName ?? null,
      lastName: input.lastName ?? null,
      workspaceId: input.workspaceId ?? null,
      userId: input.userId ?? null,
    },
  });
}
