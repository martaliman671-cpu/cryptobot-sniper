import { prisma } from "@/lib/db";

export interface RecordPenaltyInput {
  workspaceId: string;
  type: string;
  severity: string;
  sourceConnectionId?: string | null;
  caughtOrderId?: string | null;
  payload?: Record<string, unknown> | null;
}

export async function recordPenaltyEvent(input: RecordPenaltyInput) {
  return prisma.penaltyEvent.create({
    data: {
      workspaceId: input.workspaceId,
      type: input.type,
      severity: input.severity,
      sourceConnectionId: input.sourceConnectionId ?? undefined,
      caughtOrderId: input.caughtOrderId ?? undefined,
      payload: (input.payload ?? undefined) as any,
    },
  });
}

export async function getPenaltySummary(workspaceId: string, since?: Date) {
  const where: { workspaceId: string; createdAt?: { gte: Date } } = { workspaceId };
  if (since) where.createdAt = { gte: since };
  const events = await prisma.penaltyEvent.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const byType: Record<string, number> = {};
  const bySeverity: Record<string, number> = {};
  for (const e of events) {
    byType[e.type] = (byType[e.type] ?? 0) + 1;
    bySeverity[e.severity] = (bySeverity[e.severity] ?? 0) + 1;
  }
  return { events, byType, bySeverity, total: events.length };
}
