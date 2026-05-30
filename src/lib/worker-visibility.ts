import type { Prisma } from "@prisma/client";
import type { SessionUser } from "@/lib/rbac";

export function getWorkerOwnedSourceConnectionOwnerId(user: SessionUser) {
  return user.role === "WORKER" ? user.id : undefined;
}

export function withWorkerCaughtOrderScope(
  user: SessionUser,
  where: Prisma.CaughtOrderWhereInput = {},
): Prisma.CaughtOrderWhereInput {
  const ownerUserId = getWorkerOwnedSourceConnectionOwnerId(user);
  if (!ownerUserId) return where;
  return {
    ...where,
    sourceConnection: {
      is: {
        ownerUserId,
      },
    },
  };
}

export function withWorkerProcessingAttemptScope(
  user: SessionUser,
  where: Prisma.ProcessingAttemptWhereInput = {},
): Prisma.ProcessingAttemptWhereInput {
  const ownerUserId = getWorkerOwnedSourceConnectionOwnerId(user);
  if (!ownerUserId) return where;
  return {
    ...where,
    sourceConnection: {
      is: {
        ownerUserId,
      },
    },
  };
}

export function withWorkerIncomingOrderScope(
  user: SessionUser,
  where: Prisma.IncomingOrderWhereInput = {},
): Prisma.IncomingOrderWhereInput {
  const ownerUserId = getWorkerOwnedSourceConnectionOwnerId(user);
  if (!ownerUserId) return where;
  return {
    ...where,
    sourceConnection: {
      is: {
        ownerUserId,
      },
    },
  };
}

export function withWorkerSourceConnectionScope(
  user: SessionUser,
  where: Prisma.SourceConnectionWhereInput = {},
): Prisma.SourceConnectionWhereInput {
  const ownerUserId = getWorkerOwnedSourceConnectionOwnerId(user);
  if (!ownerUserId) return where;
  return {
    ...where,
    ownerUserId,
  };
}
