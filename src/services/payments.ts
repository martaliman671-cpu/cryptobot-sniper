import { prisma } from "@/lib/db";
import { upsertTelegramAccount } from "@/services/telegram-accounts";
import type { PaymentStatus, Prisma } from "@prisma/client";

export interface CreatePendingPaymentInput {
  provider: string;
  providerPaymentId?: string | null;
  planId?: string;
  planCode?: string;
  workspaceId?: string | null;
  telegramAccount?: {
    telegramUserId: string;
    username?: string | null;
    firstName?: string | null;
    lastName?: string | null;
  } | null;
  payload?: Record<string, unknown> | null;
}

function paymentInclude() {
  return {
    workspace: { select: { id: true, title: true, slug: true, isActive: true } },
    telegramAccount: { select: { id: true, telegramUserId: true, username: true, firstName: true, lastName: true } },
    subscription: {
      select: {
        id: true,
        workspaceId: true,
        status: true,
        startsAt: true,
        expiresAt: true,
        graceUntil: true,
        planCode: true,
        planTitle: true,
      },
    },
    plan: { select: { id: true, code: true, title: true, priceAmount: true, priceCurrency: true, durationDays: true } },
  } satisfies Prisma.PaymentInclude;
}

export async function getPaymentById(id: string) {
  return prisma.payment.findUnique({
    where: { id },
    include: paymentInclude(),
  });
}

export async function listPayments(filters: {
  workspaceId?: string;
  status?: PaymentStatus;
  limit?: number;
  offset?: number;
} = {}) {
  const { workspaceId, status, limit = 50, offset = 0 } = filters;
  return prisma.payment.findMany({
    where: {
      ...(workspaceId ? { workspaceId } : {}),
      ...(status ? { status } : {}),
    },
    include: paymentInclude(),
    orderBy: { createdAt: "desc" },
    take: limit,
    skip: offset,
  });
}

export async function createPendingPayment(input: CreatePendingPaymentInput) {
  return prisma.$transaction(async (tx) => {
    const plan = input.planId
      ? await tx.plan.findUnique({ where: { id: input.planId } })
      : input.planCode
        ? await tx.plan.findUnique({ where: { code: input.planCode.trim().toLowerCase() } })
        : null;

    if (!plan || !plan.isActive) {
      const err = new Error("PLAN_NOT_FOUND");
      (err as any).code = "PLAN_NOT_FOUND";
      throw err;
    }

    const telegramAccount = input.telegramAccount
      ? await upsertTelegramAccount(
          {
            telegramUserId: input.telegramAccount.telegramUserId,
            username: input.telegramAccount.username,
            firstName: input.telegramAccount.firstName,
            lastName: input.telegramAccount.lastName,
            workspaceId: input.workspaceId ?? null,
          },
          tx,
        )
      : null;

    return tx.payment.create({
      data: {
        workspaceId: input.workspaceId ?? null,
        telegramAccountId: telegramAccount?.id ?? null,
        planId: plan.id,
        provider: input.provider.trim(),
        providerPaymentId: input.providerPaymentId ?? null,
        amount: plan.priceAmount,
        currency: plan.priceCurrency,
        status: "PENDING",
        payload: (input.payload ?? undefined) as Prisma.InputJsonValue | undefined,
      },
      include: paymentInclude(),
    });
  });
}

export async function updatePaymentStatus(
  id: string,
  status: PaymentStatus,
  tx: Prisma.TransactionClient = prisma,
) {
  return tx.payment.update({
    where: { id },
    data: {
      status,
      ...(status === "PAID" ? { paidAt: new Date() } : {}),
    },
  });
}
