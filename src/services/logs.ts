import { prisma } from "@/lib/db";
import type { Prisma } from "@prisma/client";

export interface LogsFilters {
  workspaceId?: string;
  ownerUserId?: string;
  sourceConnectionId?: string;
  from?: string; // ISO date
  to?: string;
  result?: "SUCCESS" | "ERROR";
  errorCode?: string;
  limit?: number;
  offset?: number;
}

export async function getLogs(filters: LogsFilters = {}) {
  const { workspaceId, ownerUserId, sourceConnectionId, from, to, result, errorCode, limit = 50, offset = 0 } = filters;
  const where: Record<string, unknown> = {};
  if (workspaceId) where.workspaceId = workspaceId;
  if (sourceConnectionId) where.sourceConnectionId = sourceConnectionId;
  if (result) where.result = result;
  if (errorCode) where.errorCode = errorCode;
  if (ownerUserId) {
    where.sourceConnection = { ownerUserId };
  }
  if (from || to) {
    where.createdAt = {};
    if (from) (where.createdAt as Record<string, Date>).gte = new Date(from);
    if (to) (where.createdAt as Record<string, Date>).lte = new Date(to);
  }

  const [items, total] = await Promise.all([
    prisma.processingAttempt.findMany({
      where,
      take: limit,
      skip: offset,
      orderBy: { createdAt: "desc" },
      include: {
        sourceConnection: { select: { id: true, title: true } },
        caughtOrder: { select: { id: true, amount: true, status: true } },
      },
    }),
    prisma.processingAttempt.count({ where }),
  ]);

  return {
    items: items.map((a) => ({
      id: a.id,
      accountId: a.sourceConnectionId,
      sourceConnectionId: a.sourceConnectionId,
      accountTitle: a.sourceConnection?.title ?? null,
      sourceConnectionTitle: a.sourceConnection?.title ?? null,
      incomingOrderId: a.incomingOrderId,
      caughtOrderId: a.caughtOrderId,
      attemptType: a.attemptType,
      result: a.result,
      errorCode: a.errorCode,
      errorMessage: a.errorMessage,
      createdAt: a.createdAt,
      amount: a.caughtOrder?.amount ? Number(a.caughtOrder.amount) : null,
    })),
    total,
  };
}

export async function createAuditLog(params: {
  userId?: string | null;
  workspaceId?: string | null;
  action: string;
  entityType?: string | null;
  entityId?: string | null;
  payload?: Record<string, unknown> | null;
}) {
  return prisma.auditLog.create({
    data: {
      userId: params.userId,
      workspaceId: params.workspaceId ?? undefined,
      action: params.action,
      entityType: params.entityType ?? null,
      entityId: params.entityId ?? null,
      payload: (params.payload ?? undefined) as Prisma.InputJsonValue | undefined,
    },
  });
}

export async function getAuditLogs(limit = 50, offset = 0) {
  return prisma.auditLog.findMany({
    take: limit,
    skip: offset,
    orderBy: { createdAt: "desc" },
    include: { user: { select: { id: true, name: true, email: true } } },
  });
}
