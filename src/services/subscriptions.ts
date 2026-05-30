import { prisma } from "@/lib/db";
import type { Prisma, PrismaClient, SubscriptionStatus, TenantSubscription } from "@prisma/client";

export type SubscriptionAccessReason =
  | "NO_WORKSPACE"
  | "WORKSPACE_DISABLED"
  | "NO_SUBSCRIPTION"
  | "SUBSCRIPTION_NOT_STARTED"
  | "SUBSCRIPTION_INACTIVE"
  | "SUBSCRIPTION_EXPIRED"
  | "OK";

export interface WorkspaceAccessState {
  ok: boolean;
  reason: SubscriptionAccessReason;
  subscription: Pick<
    TenantSubscription,
    "id" | "status" | "startsAt" | "expiresAt" | "graceUntil" | "workspaceId" | "planCode" | "planTitle"
  > | null;
}

function toAccessState(
  reason: SubscriptionAccessReason,
  subscription: WorkspaceAccessState["subscription"] = null,
): WorkspaceAccessState {
  return {
    ok: reason === "OK",
    reason,
    subscription,
  };
}

type SubscriptionDbClient = PrismaClient | Prisma.TransactionClient;

export function isSubscriptionActiveNow(
  subscription: Pick<TenantSubscription, "status" | "startsAt" | "expiresAt" | "graceUntil">,
  now = new Date(),
): WorkspaceAccessState {
  if (subscription.status !== "ACTIVE") {
    return toAccessState("SUBSCRIPTION_INACTIVE");
  }
  if (subscription.startsAt > now) {
    return toAccessState("SUBSCRIPTION_NOT_STARTED");
  }
  if (subscription.expiresAt > now) {
    return toAccessState("OK");
  }
  if (subscription.graceUntil && subscription.graceUntil > now) {
    return toAccessState("OK");
  }
  return toAccessState("SUBSCRIPTION_EXPIRED");
}

export async function getWorkspaceAccessState(
  workspaceId?: string | null,
  now = new Date(),
  db: SubscriptionDbClient = prisma,
): Promise<WorkspaceAccessState> {
  if (!workspaceId) {
    return toAccessState("NO_WORKSPACE");
  }

  const workspace = await db.workspace.findUnique({
    where: { id: workspaceId },
    select: {
      id: true,
      isActive: true,
      subscriptions: {
        orderBy: [{ startsAt: "desc" }, { createdAt: "desc" }],
        take: 5,
        select: {
          id: true,
          workspaceId: true,
          planCode: true,
          planTitle: true,
          status: true,
          startsAt: true,
          expiresAt: true,
          graceUntil: true,
        },
      },
    },
  });

  if (!workspace || !workspace.isActive) {
    return toAccessState("WORKSPACE_DISABLED");
  }

  if (workspace.subscriptions.length === 0) {
    return toAccessState("NO_SUBSCRIPTION");
  }

  const current = workspace.subscriptions.find((item) => {
    const state = isSubscriptionActiveNow(item, now);
    return state.ok;
  });
  if (current) {
    return toAccessState("OK", current);
  }

  const latest = workspace.subscriptions[0];
  const latestState = isSubscriptionActiveNow(latest, now);
  return toAccessState(latestState.reason, latest);
}

export async function assertWorkspaceHasActiveSubscription(
  workspaceId?: string | null,
  now = new Date(),
  db: SubscriptionDbClient = prisma,
) {
  const state = await getWorkspaceAccessState(workspaceId, now, db);
  if (!state.ok) {
    const err = new Error(state.reason);
    (err as any).code = "SUBSCRIPTION_REQUIRED";
    (err as any).details = state;
    throw err;
  }
  return state.subscription!;
}

export interface CreateSubscriptionFromPlanInput {
  workspaceId: string;
  planId: string;
  planCode: string;
  planTitle: string;
  priceAmount: Prisma.Decimal | string | number;
  priceCurrency: string;
  durationDays: number;
  startsAt?: Date;
  autoRenew?: boolean;
  status?: SubscriptionStatus;
}

export async function createSubscriptionFromPlan(input: CreateSubscriptionFromPlanInput, tx: Prisma.TransactionClient = prisma) {
  const startsAt = input.startsAt ?? new Date();
  const expiresAt = new Date(startsAt);
  expiresAt.setDate(expiresAt.getDate() + input.durationDays);

  return tx.tenantSubscription.create({
    data: {
      workspaceId: input.workspaceId,
      planId: input.planId,
      planCode: input.planCode,
      planTitle: input.planTitle,
      status: input.status ?? "ACTIVE",
      startsAt,
      expiresAt,
      graceUntil: null,
      priceAmount: String(input.priceAmount),
      priceCurrency: input.priceCurrency.toUpperCase(),
      durationDays: input.durationDays,
      autoRenew: input.autoRenew ?? false,
    },
  });
}

export interface GrantWorkspaceSubscriptionInput {
  workspaceId: string;
  planId: string;
  startsAt?: Date;
  extendFromLatest?: boolean;
}

function getCoverageEndDate(latest: { expiresAt: Date; graceUntil: Date | null } | null, now: Date) {
  if (!latest) return now;
  const graceOrExpiry = latest.graceUntil && latest.graceUntil > latest.expiresAt ? latest.graceUntil : latest.expiresAt;
  return graceOrExpiry > now ? graceOrExpiry : now;
}

export async function grantWorkspaceSubscription(
  input: GrantWorkspaceSubscriptionInput,
  tx: Prisma.TransactionClient = prisma,
) {
  const workspace = await tx.workspace.findUnique({
    where: { id: input.workspaceId },
    select: { id: true, isActive: true },
  });

  if (!workspace) {
    const err = new Error("WORKSPACE_NOT_FOUND");
    (err as any).code = "WORKSPACE_NOT_FOUND";
    throw err;
  }

  const plan = await tx.plan.findUnique({
    where: { id: input.planId },
    select: {
      id: true,
      code: true,
      title: true,
      priceAmount: true,
      priceCurrency: true,
      durationDays: true,
      isActive: true,
    },
  });

  if (!plan || !plan.isActive) {
    const err = new Error("PLAN_NOT_FOUND");
    (err as any).code = "PLAN_NOT_FOUND";
    throw err;
  }

  const now = input.startsAt ?? new Date();
  const latestSubscription = input.extendFromLatest === false
    ? null
    : await tx.tenantSubscription.findFirst({
        where: { workspaceId: input.workspaceId },
        orderBy: [{ expiresAt: "desc" }, { createdAt: "desc" }],
        select: {
          expiresAt: true,
          graceUntil: true,
        },
      });

  const startsAt = input.startsAt ?? getCoverageEndDate(latestSubscription, now);

  return createSubscriptionFromPlan(
    {
      workspaceId: input.workspaceId,
      planId: plan.id,
      planCode: plan.code,
      planTitle: plan.title,
      priceAmount: plan.priceAmount,
      priceCurrency: plan.priceCurrency,
      durationDays: plan.durationDays,
      startsAt,
      status: "ACTIVE",
    },
    tx,
  );
}

export async function listSubscriptions(filters: {
  workspaceId?: string;
  status?: SubscriptionStatus;
  limit?: number;
  offset?: number;
} = {}) {
  const { workspaceId, status, limit = 50, offset = 0 } = filters;
  return prisma.tenantSubscription.findMany({
    where: {
      ...(workspaceId ? { workspaceId } : {}),
      ...(status ? { status } : {}),
    },
    include: {
      workspace: { select: { id: true, title: true, slug: true, isActive: true } },
      plan: { select: { id: true, code: true, title: true, priceAmount: true, priceCurrency: true, durationDays: true } },
    },
    orderBy: [{ createdAt: "desc" }],
    take: limit,
    skip: offset,
  });
}

export async function disableSubscription(id: string) {
  return prisma.tenantSubscription.update({
    where: { id },
    data: {
      status: "DISABLED",
      graceUntil: null,
    },
  });
}

export async function cancelSubscription(id: string) {
  return prisma.tenantSubscription.update({
    where: { id },
    data: {
      status: "CANCELED",
      graceUntil: null,
    },
  });
}

export async function expireSubscriptions(now = new Date()) {
  return prisma.tenantSubscription.updateMany({
    where: {
      status: "ACTIVE",
      expiresAt: { lte: now },
      OR: [{ graceUntil: null }, { graceUntil: { lte: now } }],
    },
    data: {
      status: "EXPIRED",
      graceUntil: null,
    },
  });
}
