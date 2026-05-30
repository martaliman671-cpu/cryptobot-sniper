import { prisma } from "@/lib/db";
import type { Prisma } from "@prisma/client";

function withOwnerFilter<T extends Prisma.CaughtOrderWhereInput | Prisma.IncomingOrderWhereInput | Prisma.ProcessingAttemptWhereInput>(
  where: T,
  ownerUserId?: string,
): T {
  if (!ownerUserId) return where;
  return {
    ...where,
    sourceConnection: {
      ...((where as any).sourceConnection ?? {}),
      ownerUserId,
    },
  } as T;
}

function withSourceConnectionOwnerFilter(
  where: Prisma.SourceConnectionWhereInput,
  ownerUserId?: string,
) {
  if (!ownerUserId) return where;
  return {
    ...where,
    ownerUserId,
  };
}

export async function getSummary(workspaceId?: string, ownerUserId?: string) {
  const [
    successful,
    attempts,
    totalIncoming,
    caughtCount,
    totalIncome,
    income24h,
    income1dAgo,
    income2dAgo,
    accountsStarted,
    accountsAnalysis,
    errors401,
    errors403,
    errors429,
    errors502,
  ] = await Promise.all([
    prisma.processingAttempt.count({ where: withOwnerFilter({ result: "SUCCESS", ...(workspaceId ? { workspaceId } : {}) }, ownerUserId) }),
    prisma.processingAttempt.count({ where: withOwnerFilter(workspaceId ? { workspaceId } : {}, ownerUserId) }),
    prisma.incomingOrder.count({ where: withOwnerFilter(workspaceId ? { workspaceId } : {}, ownerUserId) }),
    prisma.caughtOrder.count({
      where: withOwnerFilter({
        ...(workspaceId ? { workspaceId } : {}),
        status: { in: ["NEW", "CLAIMED"] },
      }, ownerUserId),
    }),
    prisma.caughtOrder.aggregate({
      where: withOwnerFilter({ status: { in: ["PAID", "SUCCESS"] }, ...(workspaceId ? { workspaceId } : {}) }, ownerUserId),
      _sum: { amount: true },
    }),
    incomeSumSinceHours(24, workspaceId, ownerUserId),
    incomeSumBetweenHours(24, 48, workspaceId, ownerUserId),
    incomeSumBetweenHours(48, 72, workspaceId, ownerUserId),
    prisma.sourceConnection.count({
      where: withSourceConnectionOwnerFilter({ status: "CONNECTED", isActive: true, ...(workspaceId ? { workspaceId } : {}) }, ownerUserId),
    }),
    prisma.sourceConnection.count({
      where: withSourceConnectionOwnerFilter({ status: "DEGRADED", isActive: true, ...(workspaceId ? { workspaceId } : {}) }, ownerUserId),
    }),
    prisma.processingAttempt.count({
      where: withOwnerFilter({ result: "ERROR", errorCode: "401", ...(workspaceId ? { workspaceId } : {}) }, ownerUserId),
    }),
    prisma.processingAttempt.count({
      where: withOwnerFilter({ result: "ERROR", errorCode: "403", ...(workspaceId ? { workspaceId } : {}) }, ownerUserId),
    }),
    prisma.processingAttempt.count({
      where: withOwnerFilter({ result: "ERROR", errorCode: "429", ...(workspaceId ? { workspaceId } : {}) }, ownerUserId),
    }),
    prisma.processingAttempt.count({
      where: withOwnerFilter({ result: "ERROR", errorCode: "502", ...(workspaceId ? { workspaceId } : {}) }, ownerUserId),
    }),
  ]);

  const totalIncomeNum = totalIncome._sum.amount ? Number(totalIncome._sum.amount) : 0;
  const conv = attempts > 0 ? (successful / attempts) * 100 : 0;

  return {
    successful,
    attempts,
    total: totalIncoming,
    caughtOrdersCount: caughtCount,
    totalIncome: totalIncomeNum,
    income24h,
    income1dAgo,
    income2dAgo,
    accountsStarted,
    accountsAnalysis,
    errorsByCode: { "401": errors401, "403": errors403, "429": errors429, "502": errors502 },
    conversionPercent: Math.round(conv * 100) / 100,
  };
}

async function incomeSumSinceHours(hours: number, workspaceId?: string, ownerUserId?: string): Promise<number> {
  const since = new Date(Date.now() - hours * 60 * 60 * 1000);
  const r = await prisma.caughtOrder.aggregate({
    where: withOwnerFilter({
      status: { in: ["PAID", "SUCCESS"] },
      processedAt: { gte: since },
      ...(workspaceId ? { workspaceId } : {}),
    }, ownerUserId),
    _sum: { amount: true },
  });
  return r._sum.amount ? Number(r._sum.amount) : 0;
}

async function incomeSumBetweenHours(fromHours: number, toHours: number, workspaceId?: string, ownerUserId?: string): Promise<number> {
  const to = new Date(Date.now() - fromHours * 60 * 60 * 1000);
  const from = new Date(Date.now() - toHours * 60 * 60 * 1000);
  const r = await prisma.caughtOrder.aggregate({
    where: withOwnerFilter({
      status: { in: ["PAID", "SUCCESS"] },
      processedAt: { gte: from, lt: to },
      ...(workspaceId ? { workspaceId } : {}),
    }, ownerUserId),
    _sum: { amount: true },
  });
  return r._sum.amount ? Number(r._sum.amount) : 0;
}

export async function getIncomeChart(days: number = 14, workspaceId?: string, ownerUserId?: string) {
  const start = new Date();
  start.setDate(start.getDate() - days);
  start.setHours(0, 0, 0, 0);

  const orders = await prisma.caughtOrder.findMany({
    where: withOwnerFilter({
      status: { in: ["PAID", "SUCCESS"] },
      processedAt: { gte: start },
      ...(workspaceId ? { workspaceId } : {}),
    }, ownerUserId),
    select: { processedAt: true, amount: true },
  });

  const byDay: Record<string, number> = {};
  for (let i = 0; i < days; i++) {
    const d = new Date(start);
    d.setDate(d.getDate() + i);
    byDay[d.toISOString().slice(0, 10)] = 0;
  }
  for (const o of orders) {
    if (!o.processedAt) continue;
    const key = o.processedAt.toISOString().slice(0, 10);
    if (byDay[key] !== undefined) byDay[key] += Number(o.amount);
  }
  return Object.entries(byDay).sort(([a], [b]) => a.localeCompare(b));
}

export async function getErrorsChart(workspaceId?: string, ownerUserId?: string) {
  const groups = await prisma.processingAttempt.groupBy({
    by: ["errorCode"],
    where: withOwnerFilter({ result: "ERROR", ...(workspaceId ? { workspaceId } : {}) }, ownerUserId),
    _count: { id: true },
  });
  return groups.map((g) => ({ code: g.errorCode || "OTHER", count: g._count.id }));
}

export async function getRecentAttempts(limit: number = 20, workspaceId?: string, ownerUserId?: string) {
  const list = await prisma.processingAttempt.findMany({
    where: withOwnerFilter(workspaceId ? { workspaceId } : {}, ownerUserId),
    take: limit,
    orderBy: { createdAt: "desc" },
    include: {
      sourceConnection: { select: { id: true, title: true } },
      caughtOrder: { select: { id: true, amount: true, status: true } },
    },
  });
  return list.map((a) => ({
    id: a.id,
    accountId: a.sourceConnectionId,
    sourceConnectionId: a.sourceConnectionId,
    accountTitle: a.sourceConnection?.title ?? null,
    sourceConnectionTitle: a.sourceConnection?.title ?? null,
    attemptType: a.attemptType,
    result: a.result,
    errorCode: a.errorCode,
    errorMessage: a.errorMessage,
    createdAt: a.createdAt,
    caughtOrderId: a.caughtOrderId,
    amount: a.caughtOrder?.amount ? Number(a.caughtOrder.amount) : null,
  }));
}

export async function getRecentErrors(limit: number = 10, workspaceId?: string, ownerUserId?: string) {
  const list = await prisma.processingAttempt.findMany({
    where: withOwnerFilter({ result: "ERROR", ...(workspaceId ? { workspaceId } : {}) }, ownerUserId),
    take: limit,
    orderBy: { createdAt: "desc" },
    include: { sourceConnection: { select: { id: true, title: true } } },
  });
  return list.map((a) => ({
    id: a.id,
    accountId: a.sourceConnectionId,
    sourceConnectionId: a.sourceConnectionId,
    accountTitle: a.sourceConnection?.title ?? null,
    sourceConnectionTitle: a.sourceConnection?.title ?? null,
    errorCode: a.errorCode,
    errorMessage: a.errorMessage,
    createdAt: a.createdAt,
  }));
}
