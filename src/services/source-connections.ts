import { prisma } from "@/lib/db";
import { encryptToken, maskToken } from "@/lib/crypto";
import { DEFAULT_MAX_ACTIVE_CONNECTIONS_PER_WORKSPACE } from "@/lib/constants";
import { requestImmediateSourceSync } from "@/services/ingestion-nudges";
import type {
  Prisma,
  SourceConnectionRuntimeMode,
  SourceConnectionStatus,
  SourceConnectionSyncMode,
} from "@prisma/client";

const sourceConnectionOwnerInclude = {
  ownerUser: {
    select: {
      id: true,
      name: true,
      email: true,
    },
  },
} satisfies Prisma.SourceConnectionInclude;

type SourceConnectionRecord = Prisma.SourceConnectionGetPayload<{
  include: typeof sourceConnectionOwnerInclude;
}>;

const ACTIVE_SYNCABLE_STATUSES: SourceConnectionStatus[] = ["CONNECTED", "DEGRADED"];

export type SourceConnectionScope = {
  workspaceId: string;
  ownerUserId?: string | null;
};

export type SafeSourceConnection = Omit<SourceConnectionRecord, "accessTokenEnc" | "ownerUser"> & {
  accessTokenMasked: string;
  ownerUserName: string | null;
  ownerUserEmail: string | null;
};

function buildSourceConnectionWhere(
  scope: SourceConnectionScope,
  extra: Prisma.SourceConnectionWhereInput = {},
): Prisma.SourceConnectionWhereInput {
  return {
    ...extra,
    workspaceId: scope.workspaceId,
    ...(scope.ownerUserId ? { ownerUserId: scope.ownerUserId } : {}),
  };
}

function toSafeSourceConnection(conn: SourceConnectionRecord): SafeSourceConnection {
  const { accessTokenEnc, ownerUser, ...safe } = conn;
  return {
    ...safe,
    accessTokenMasked: conn.accessTokenHint || maskToken(accessTokenEnc),
    ownerUserName: ownerUser?.name ?? null,
    ownerUserEmail: ownerUser?.email ?? null,
  };
}

function normalizeTakeAmount(value: number | null | undefined) {
  if (value == null) return null;
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.floor(value);
}

export async function listSourceConnections(
  scope: SourceConnectionScope,
): Promise<SafeSourceConnection[]> {
  const items = await prisma.sourceConnection.findMany({
    where: buildSourceConnectionWhere(scope),
    include: sourceConnectionOwnerInclude,
    orderBy: { createdAt: "desc" },
  });
  return items.map(toSafeSourceConnection);
}

export async function getSourceConnection(
  scope: SourceConnectionScope,
  id: string,
): Promise<SafeSourceConnection | null> {
  const conn = await prisma.sourceConnection.findFirst({
    where: buildSourceConnectionWhere(scope, { id }),
    include: sourceConnectionOwnerInclude,
  });
  if (!conn) return null;
  return toSafeSourceConnection(conn);
}

export interface CreateSourceConnectionInput {
  workspaceId: string;
  ownerUserId?: string | null;
  title: string;
  accessToken: string;
  type?: "CRYPTOBOT_TOKEN";
  tokenSource?: "APP_CR_BOT_BROWSER";
  runtimeMode?: SourceConnectionRuntimeMode;
  apiBaseUrl?: string | null;
  browserDebugUrl?: string | null;
  captureNodeId?: string | null;
  confirmMethodId?: string | null;
  requestTimeoutMs?: number | null;
  minTakeAmountRub?: number | null;
  maxTakeAmountRub?: number | null;
  syncMode?: SourceConnectionSyncMode;
}

export async function createSourceConnection(
  input: CreateSourceConnectionInput,
): Promise<SafeSourceConnection> {
  const activeCount = await prisma.sourceConnection.count({
    where: {
      workspaceId: input.workspaceId,
      isActive: true,
      status: { in: ["CONNECTED", "DEGRADED"] },
    },
  });
  if (activeCount >= DEFAULT_MAX_ACTIVE_CONNECTIONS_PER_WORKSPACE) {
    const err = new Error("TOO_MANY_ACTIVE_CONNECTIONS");
    (err as any).code = "TOO_MANY_ACTIVE_CONNECTIONS";
    throw err;
  }

  const encrypted = await encryptToken(input.accessToken);

  const conn = await prisma.sourceConnection.create({
    data: {
      workspaceId: input.workspaceId,
      ownerUserId: input.ownerUserId ?? null,
      title: input.title,
      type: "CRYPTOBOT_TOKEN",
      tokenSource: "APP_CR_BOT_BROWSER",
      runtimeMode: input.runtimeMode ?? "MOCK",
      accessTokenEnc: encrypted,
      accessTokenHint: maskToken(input.accessToken),
      apiBaseUrl: input.apiBaseUrl?.trim() || null,
      browserDebugUrl: input.browserDebugUrl?.trim() || null,
      captureNodeId: input.captureNodeId?.trim() || null,
      confirmMethodId: input.confirmMethodId?.trim() || null,
      requestTimeoutMs: input.requestTimeoutMs ?? null,
      minTakeAmountRub: normalizeTakeAmount(input.minTakeAmountRub),
      maxTakeAmountRub: normalizeTakeAmount(input.maxTakeAmountRub),
      syncMode: input.syncMode ?? "FAST",
      status: "DISCONNECTED",
      isActive: true,
    },
    include: sourceConnectionOwnerInclude,
  });

  return toSafeSourceConnection(conn);
}

export interface UpdateSourceConnectionInput {
  title?: string;
  accessToken?: string;
  runtimeMode?: SourceConnectionRuntimeMode;
  apiBaseUrl?: string | null;
  browserDebugUrl?: string | null;
  captureNodeId?: string | null;
  confirmMethodId?: string | null;
  requestTimeoutMs?: number | null;
  minTakeAmountRub?: number | null;
  maxTakeAmountRub?: number | null;
  syncMode?: SourceConnectionSyncMode;
  isActive?: boolean;
}

export async function updateSourceConnection(
  scope: SourceConnectionScope,
  id: string,
  input: UpdateSourceConnectionInput,
): Promise<SafeSourceConnection | null> {
  const data: Prisma.SourceConnectionUpdateManyMutationInput = {};
  if (input.title !== undefined) data.title = input.title;
  if (input.runtimeMode !== undefined) data.runtimeMode = input.runtimeMode;
  if (input.apiBaseUrl !== undefined) data.apiBaseUrl = input.apiBaseUrl?.trim() || null;
  if (input.browserDebugUrl !== undefined) data.browserDebugUrl = input.browserDebugUrl?.trim() || null;
  if (input.captureNodeId !== undefined) data.captureNodeId = input.captureNodeId?.trim() || null;
  if (input.confirmMethodId !== undefined) data.confirmMethodId = input.confirmMethodId?.trim() || null;
  if (input.requestTimeoutMs !== undefined) data.requestTimeoutMs = input.requestTimeoutMs ?? null;
  if (input.minTakeAmountRub !== undefined) data.minTakeAmountRub = normalizeTakeAmount(input.minTakeAmountRub);
  if (input.maxTakeAmountRub !== undefined) data.maxTakeAmountRub = normalizeTakeAmount(input.maxTakeAmountRub);
  if (input.syncMode !== undefined) data.syncMode = input.syncMode;
  if (input.isActive !== undefined) data.isActive = input.isActive;
  if (input.accessToken !== undefined) {
    data.accessTokenEnc = await encryptToken(input.accessToken);
    data.accessTokenHint = maskToken(input.accessToken);
    data.requiresTokenRefresh = false;
    data.lastErrorKind = null;
    data.lastErrorMessage = null;
    data.lastHttpStatus = null;
  }

  const conn = await prisma.sourceConnection.updateMany({
    where: buildSourceConnectionWhere(scope, { id }),
    data,
  });
  if (conn.count === 0) return null;

  const fresh = await prisma.sourceConnection.findUnique({
    where: { id },
    include: sourceConnectionOwnerInclude,
  });
  if (!fresh) return null;

  const shouldNudgeWorker =
    fresh.isActive &&
    ACTIVE_SYNCABLE_STATUSES.includes(fresh.status) &&
    (
      input.accessToken !== undefined ||
      input.runtimeMode !== undefined ||
      input.apiBaseUrl !== undefined ||
      input.browserDebugUrl !== undefined ||
      input.captureNodeId !== undefined ||
      input.confirmMethodId !== undefined ||
      input.requestTimeoutMs !== undefined ||
      input.minTakeAmountRub !== undefined ||
      input.maxTakeAmountRub !== undefined ||
      input.syncMode !== undefined ||
      input.isActive !== undefined
    );

  if (shouldNudgeWorker) {
    requestImmediateSourceSync(fresh.id);
  }

  return toSafeSourceConnection(fresh);
}

export async function deleteSourceConnection(
  scope: SourceConnectionScope,
  id: string,
): Promise<boolean> {
  const res = await prisma.sourceConnection.deleteMany({
    where: buildSourceConnectionWhere(scope, { id }),
  });
  return res.count > 0;
}

async function changeStatus(
  scope: SourceConnectionScope,
  id: string,
  status: SourceConnectionStatus,
): Promise<SafeSourceConnection | null> {
  if (status === "CONNECTED" || status === "DEGRADED") {
    const activeCount = await prisma.sourceConnection.count({
      where: {
        workspaceId: scope.workspaceId,
        isActive: true,
        status: { in: ["CONNECTED", "DEGRADED"] },
      },
    });
    if (activeCount >= DEFAULT_MAX_ACTIVE_CONNECTIONS_PER_WORKSPACE) {
      const err = new Error("TOO_MANY_ACTIVE_CONNECTIONS");
      (err as any).code = "TOO_MANY_ACTIVE_CONNECTIONS";
      throw err;
    }
  }

  const res = await prisma.sourceConnection.updateMany({
    where: buildSourceConnectionWhere(scope, { id }),
    data: { status },
  });
  if (res.count === 0) return null;

  const fresh = await prisma.sourceConnection.findUnique({
    where: { id },
    include: sourceConnectionOwnerInclude,
  });
  if (!fresh) return null;
  return toSafeSourceConnection(fresh);
}

export function startSourceConnection(
  scope: SourceConnectionScope,
  id: string,
) {
  return changeStatus(scope, id, "CONNECTED").then((conn) => {
    if (conn?.isActive && ACTIVE_SYNCABLE_STATUSES.includes(conn.status)) {
      requestImmediateSourceSync(conn.id);
    }

    return conn;
  });
}

export function stopSourceConnection(
  scope: SourceConnectionScope,
  id: string,
) {
  return changeStatus(scope, id, "STOPPED");
}
