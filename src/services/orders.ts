import { prisma } from "@/lib/db";
import * as logsService from "@/services/logs";
import * as penaltyService from "@/services/penalty";
import type { CaughtOrderStatus } from "@prisma/client";
import type { SessionUser } from "@/lib/rbac";
import { withWorkerCaughtOrderScope } from "@/lib/worker-visibility";

export function validateCaughtOrderTransition(
  from: CaughtOrderStatus,
  to: CaughtOrderStatus,
): boolean {
  if (from === to) return true;
  switch (from) {
    case "NEW":
      return ["CLAIMED", "CANCELED", "DISPUTED", "PAID"].includes(to);
    case "CLAIMED":
      return ["PAID", "FAILED", "CANCELED", "DISPUTED", "BANK_ERROR"].includes(to);
    case "PAID":
      return ["SUCCESS", "FAILED", "DISPUTED", "BANK_ERROR"].includes(to);
    case "DISPUTED":
      return ["SUCCESS", "FAILED", "CANCELED"].includes(to);
    case "BANK_ERROR":
      return ["FAILED", "CANCELED", "DISPUTED"].includes(to);
    case "SUCCESS":
    case "FAILED":
    case "CANCELED":
      return false;
    default:
      return false;
  }
}

export async function listCaughtOrders(
  workspaceId: string,
  status?: CaughtOrderStatus[],
  limit = 150,
  user?: SessionUser,
) {
  const where: any = user
    ? withWorkerCaughtOrderScope(user, { workspaceId })
    : { workspaceId };
  if (status?.length) where.status = { in: status };
  return prisma.caughtOrder.findMany({
    where,
    take: limit,
    orderBy: { createdAt: "desc" },
    include: {
      sourceConnection: { select: { id: true, title: true, status: true } },
      operator: { select: { id: true, name: true, email: true } },
      incomingOrder: true,
    },
  });
}

export async function getCaughtOrderForUser(
  id: string,
  user: SessionUser,
) {
  const order = await prisma.caughtOrder.findUnique({
    where: { id },
    include: {
      sourceConnection: { select: { id: true, title: true, workspaceId: true, ownerUserId: true } },
      operator: { select: { id: true, name: true, email: true } },
      incomingOrder: true,
    },
  });
  if (!order) return null;
  if (user.role !== "SUPER_ADMIN" && user.workspaceId !== order.workspaceId) {
    return null;
  }
  if (user.role === "WORKER" && order.sourceConnection?.ownerUserId !== user.id) {
    return null;
  }
  return order;
}

export async function claimOrder(
  orderId: string,
  user: SessionUser,
) {
  if ((user.role !== "WORKER" && user.role !== "TENANT_ADMIN") || !user.workspaceId) {
    const err = new Error("FORBIDDEN");
    (err as any).code = "FORBIDDEN";
    throw err;
  }

  const order = await prisma.caughtOrder.findUnique({ where: { id: orderId } });
  if (!order || order.workspaceId !== user.workspaceId) {
    const err = new Error("NOT_FOUND");
    (err as any).code = "NOT_FOUND";
    throw err;
  }

  if (user.role === "WORKER") {
    const sourceConnection = await prisma.sourceConnection.findUnique({
      where: { id: order.sourceConnectionId },
      select: { ownerUserId: true },
    });
    if (sourceConnection?.ownerUserId !== user.id) {
      const err = new Error("NOT_FOUND");
      (err as any).code = "NOT_FOUND";
      throw err;
    }
  }

  if (!validateCaughtOrderTransition(order.status, "CLAIMED")) {
    const err = new Error("INVALID_STATUS_TRANSITION");
    (err as any).code = "INVALID_STATUS_TRANSITION";
    throw err;
  }

  const updated = await prisma.caughtOrder.update({
    where: { id: orderId },
    data: {
      status: "CLAIMED",
      operatorId: user.id,
      claimedAt: new Date(),
    },
    include: {
      sourceConnection: { select: { id: true, title: true } },
      operator: { select: { id: true, name: true } },
    },
  });
  await logsService.createAuditLog({
    userId: user.id,
    workspaceId: order.workspaceId,
    action: "ORDER_CLAIMED",
    entityType: "CaughtOrder",
    entityId: orderId,
    payload: { previousStatus: order.status },
  });
  return updated;
}

async function updateStatus(
  orderId: string,
  user: SessionUser,
  to: CaughtOrderStatus,
  comment?: string,
) {
  if ((user.role !== "WORKER" && user.role !== "TENANT_ADMIN") || !user.workspaceId) {
    const err = new Error("FORBIDDEN");
    (err as any).code = "FORBIDDEN";
    throw err;
  }

  const order = await prisma.caughtOrder.findUnique({ where: { id: orderId } });
  if (!order || order.workspaceId !== user.workspaceId) {
    const err = new Error("NOT_FOUND");
    (err as any).code = "NOT_FOUND";
    throw err;
  }

  if (user.role === "WORKER") {
    const sourceConnection = await prisma.sourceConnection.findUnique({
      where: { id: order.sourceConnectionId },
      select: { ownerUserId: true },
    });
    if (sourceConnection?.ownerUserId !== user.id) {
      const err = new Error("NOT_FOUND");
      (err as any).code = "NOT_FOUND";
      throw err;
    }
  }

  if (!validateCaughtOrderTransition(order.status, to)) {
    const err = new Error("INVALID_STATUS_TRANSITION");
    (err as any).code = "INVALID_STATUS_TRANSITION";
    throw err;
  }

  const data: any = {
    status: to,
    comment: comment ?? order.comment,
  };

  if (!order.operatorId) {
    data.operatorId = user.id;
  }

  if (!order.claimedAt) {
    data.claimedAt = new Date();
  }

  if (["PAID", "SUCCESS", "FAILED", "CANCELED"].includes(to)) {
    data.processedAt = new Date();
  }

  const updated = await prisma.caughtOrder.update({
    where: { id: orderId },
    data,
    include: {
      sourceConnection: { select: { id: true, title: true } },
      operator: { select: { id: true, name: true, email: true } },
    },
  });
  await logsService.createAuditLog({
    userId: user.id,
    workspaceId: order.workspaceId,
    action: `ORDER_STATUS_${to}`,
    entityType: "CaughtOrder",
    entityId: orderId,
    payload: { previousStatus: order.status, to, comment },
  });
  if (to === "CANCELED") {
    await penaltyService
      .recordPenaltyEvent({
        workspaceId: order.workspaceId,
        type: "ORDER_CANCELED",
        severity: "LOW",
        caughtOrderId: orderId,
        payload: { previousStatus: order.status },
      })
      .catch(() => {});
  }
  return updated;
}

export function markPaid(
  orderId: string,
  user: SessionUser,
  comment?: string,
) {
  return updateStatus(orderId, user, "PAID", comment);
}

export function markSuccess(
  orderId: string,
  user: SessionUser,
  comment?: string,
) {
  return updateStatus(orderId, user, "SUCCESS", comment);
}

export function markFailed(
  orderId: string,
  user: SessionUser,
  comment?: string,
) {
  return updateStatus(orderId, user, "FAILED", comment);
}

export function cancelOrder(
  orderId: string,
  user: SessionUser,
  comment?: string,
) {
  return updateStatus(orderId, user, "CANCELED", comment);
}
