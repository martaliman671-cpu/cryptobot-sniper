import type { CaughtOrderStatus, SourceConnectionRuntimeMode } from "@prisma/client";
import { prisma } from "@/lib/db";
import { decryptToken } from "@/lib/crypto";
import type { SessionUser } from "@/lib/rbac";
import { publishOrderUpdated } from "@/lib/realtime";
import { withWorkerCaughtOrderScope } from "@/lib/worker-visibility";
import { signalIngestionWake } from "@/services/ingestion-signals";
import { requestImmediateRemoteConfirm } from "@/services/ingestion-nudges";
import { markPaid } from "@/services/orders";
import { createAuditLog } from "@/services/logs";
import { resolveRemoteConfirmUpdate, shouldRetryRemoteConfirm } from "@/services/remote-confirm";

type MarkPaidAndConfirmResult = {
  orderId: string;
  localStatus: "PAID" | "SUCCESS";
  remoteConfirmStatus: "CONFIRMED" | "PENDING" | "FAILED" | "ERROR";
  remoteConfirmError: string | null;
  remoteStatus: string | null;
};

type MarkPaidContext = {
  id: string;
  workspaceId: string;
  sourceConnectionId: string;
  incomingOrderId: string;
  status: CaughtOrderStatus;
  remoteConfirmStatus: string | null;
  incomingOrder: {
    id: string;
    externalOrderId: string;
  };
  sourceConnection: {
    id: string;
    accessTokenEnc: string;
    runtimeMode: SourceConnectionRuntimeMode;
    apiBaseUrl: string | null;
    browserDebugUrl: string | null;
    captureNodeId: string | null;
    requestTimeoutMs: number | null;
    confirmMethodId: string | null;
  };
};

function shouldDeferLiveBrowserConfirmToWorker(context: MarkPaidContext) {
  return context.sourceConnection.runtimeMode === "LIVE_BROWSER_TOKEN";
}

export async function markCaughtOrderPaidAndConfirm(params: {
  orderId: string;
  user: SessionUser;
  comment?: string;
}): Promise<MarkPaidAndConfirmResult> {
  const context = await getMarkPaidContext(params.orderId, params.user);
  if (!context) {
    const err = new Error("NOT_FOUND");
    (err as { code?: string }).code = "NOT_FOUND";
    throw err;
  }

  if (context.status === "SUCCESS" && context.remoteConfirmStatus === "CONFIRMED") {
    return {
      orderId: context.id,
      localStatus: "SUCCESS",
      remoteConfirmStatus: "CONFIRMED",
      remoteConfirmError: null,
      remoteStatus: "completed",
    };
  }

  await markPaid(context.id, params.user, params.comment);
  await prisma.caughtOrder.update({
    where: { id: context.id },
    data: {
      remoteConfirmStatus: "PENDING",
      remoteConfirmError: null,
    },
  });
  publishOrderUpdated(context.workspaceId, context.id, context.sourceConnectionId);

  const externalOrderId = context.incomingOrder.externalOrderId?.trim();
  const shouldDeferRemoteConfirmToWorker = shouldDeferLiveBrowserConfirmToWorker(context);
  try {
    if (!externalOrderId) {
      return persistRemoteConfirmProblem(context, {
        errorCode: "MISSING_EXTERNAL_ORDER_ID",
        errorMessage: "External order ID is missing for remote confirmation.",
        remoteConfirmStatus: "FAILED",
      });
    }

    if (shouldDeferRemoteConfirmToWorker) {
      await prisma.processingAttempt.create({
        data: {
          workspaceId: context.workspaceId,
          sourceConnectionId: context.sourceConnectionId,
          incomingOrderId: context.incomingOrderId,
          caughtOrderId: context.id,
          attemptType: "REMOTE_CONFIRM",
          result: "PENDING",
          errorCode: "QUEUED_FOR_WORKER_SESSION",
          errorMessage: "Queued live browser confirm in worker session.",
          payload: {
            externalOrderId,
            localStatus: "PAID",
            remoteStatus: null,
            initiatedBy: params.user.id,
            queuedToWorker: true,
          },
        },
      });

      requestImmediateRemoteConfirm(context.sourceConnectionId);

      return {
        orderId: context.id,
        localStatus: "PAID",
        remoteConfirmStatus: "PENDING",
        remoteConfirmError: null,
        remoteStatus: null,
      };
    }

    let accessToken = "";
    try {
      accessToken = await decryptToken(context.sourceConnection.accessTokenEnc);
    } catch (error) {
      if (!context.sourceConnection.browserDebugUrl?.trim()) {
        return persistRemoteConfirmProblem(context, {
          errorCode: "DECRYPT_ERROR",
          errorMessage:
            error instanceof Error
              ? `Failed to decrypt access token: ${error.message}`
              : "Failed to decrypt access token.",
          externalOrderId,
          remoteConfirmStatus: "FAILED",
        });
      }
    }

    const remoteConfirmUpdate = await resolveRemoteConfirmUpdate({
      accessToken,
      sourceConnectionId: context.sourceConnectionId,
      runtimeMode: context.sourceConnection.runtimeMode,
      apiBaseUrl: context.sourceConnection.apiBaseUrl,
      browserDebugUrl: context.sourceConnection.browserDebugUrl,
      captureNodeId: context.sourceConnection.captureNodeId,
      timeoutMs: context.sourceConnection.requestTimeoutMs,
      confirmMethodId: context.sourceConnection.confirmMethodId,
      externalOrderId,
      queuedAt: Date.now(),
    });

    await prisma.caughtOrder.update({
      where: { id: context.id },
      data: {
        status: remoteConfirmUpdate.localStatus,
        remoteConfirmStatus: remoteConfirmUpdate.remoteConfirmStatus,
        remoteConfirmError: remoteConfirmUpdate.remoteConfirmError,
      },
    });
    publishOrderUpdated(context.workspaceId, context.id, context.sourceConnectionId);

    await prisma.processingAttempt.create({
      data: {
        workspaceId: context.workspaceId,
        sourceConnectionId: context.sourceConnectionId,
        incomingOrderId: context.incomingOrderId,
        caughtOrderId: context.id,
        attemptType: "REMOTE_CONFIRM",
        result: mapRemoteConfirmAttemptResult(remoteConfirmUpdate.remoteConfirmStatus),
        errorCode: remoteConfirmUpdate.remoteConfirmStatus === "CONFIRMED" ? null : remoteConfirmUpdate.remoteConfirmStatus,
        errorMessage: remoteConfirmUpdate.remoteConfirmError,
        payload: {
          externalOrderId,
          localStatus: remoteConfirmUpdate.localStatus,
          remoteStatus: remoteConfirmUpdate.remoteStatus,
          initiatedBy: params.user.id,
        },
      },
    });

    if (remoteConfirmUpdate.localStatus === "SUCCESS") {
      await createAuditLog({
        userId: params.user.id,
        workspaceId: context.workspaceId,
        action: "ORDER_STATUS_SUCCESS",
        entityType: "CaughtOrder",
        entityId: context.id,
        payload: {
          previousStatus: "PAID",
          to: "SUCCESS",
          remoteConfirmStatus: remoteConfirmUpdate.remoteConfirmStatus,
          remoteStatus: remoteConfirmUpdate.remoteStatus,
        },
      });
    }

    if (
      shouldRetryRemoteConfirm({
        remoteConfirmStatus: remoteConfirmUpdate.remoteConfirmStatus,
        remoteConfirmError: remoteConfirmUpdate.remoteConfirmError,
      })
    ) {
      signalIngestionWake("remote-confirm-retry");
    }

    return {
      orderId: context.id,
      localStatus: remoteConfirmUpdate.localStatus,
      remoteConfirmStatus: remoteConfirmUpdate.remoteConfirmStatus,
      remoteConfirmError: remoteConfirmUpdate.remoteConfirmError,
      remoteStatus: remoteConfirmUpdate.remoteStatus,
    };
  } catch (error) {
    return persistRemoteConfirmProblem(context, {
      errorCode: "REMOTE_CONFIRM_ERROR",
      errorMessage:
        error instanceof Error
          ? `Remote confirmation failed: ${error.message}`
          : "Remote confirmation failed.",
      externalOrderId,
    });
  }
}

async function getMarkPaidContext(orderId: string, user: SessionUser): Promise<MarkPaidContext | null> {
  if ((user.role !== "WORKER" && user.role !== "TENANT_ADMIN") || !user.workspaceId) {
    const err = new Error("FORBIDDEN");
    (err as { code?: string }).code = "FORBIDDEN";
    throw err;
  }

  return prisma.caughtOrder.findFirst({
    where: withWorkerCaughtOrderScope(user, {
      id: orderId,
      workspaceId: user.workspaceId,
    }),
    select: {
      id: true,
      workspaceId: true,
      sourceConnectionId: true,
      incomingOrderId: true,
      status: true,
      remoteConfirmStatus: true,
      incomingOrder: {
        select: {
          id: true,
          externalOrderId: true,
        },
      },
      sourceConnection: {
        select: {
          id: true,
          accessTokenEnc: true,
          runtimeMode: true,
          apiBaseUrl: true,
          browserDebugUrl: true,
          captureNodeId: true,
          requestTimeoutMs: true,
          confirmMethodId: true,
        },
      },
    },
  });
}

async function persistRemoteConfirmProblem(
  context: MarkPaidContext,
  params: {
    errorCode: string;
    errorMessage: string;
    externalOrderId?: string;
    remoteConfirmStatus?: "FAILED" | "ERROR";
  },
): Promise<MarkPaidAndConfirmResult> {
  const remoteConfirmStatus = params.remoteConfirmStatus ?? "ERROR";
  await prisma.caughtOrder.update({
    where: { id: context.id },
    data: {
      status: "PAID",
      remoteConfirmStatus,
      remoteConfirmError: params.errorMessage,
    },
  });
  publishOrderUpdated(context.workspaceId, context.id, context.sourceConnectionId);

  await prisma.processingAttempt.create({
    data: {
      workspaceId: context.workspaceId,
      sourceConnectionId: context.sourceConnectionId,
      incomingOrderId: context.incomingOrderId,
      caughtOrderId: context.id,
      attemptType: "REMOTE_CONFIRM",
      result: "ERROR",
      errorCode: params.errorCode,
      errorMessage: params.errorMessage,
      payload: {
        externalOrderId: params.externalOrderId ?? null,
        localStatus: "PAID",
        remoteStatus: null,
      },
    },
  });

  if (
    shouldRetryRemoteConfirm({
      remoteConfirmStatus,
      remoteConfirmError: params.errorMessage,
    })
  ) {
    signalIngestionWake("remote-confirm-retry");
  }

  return {
    orderId: context.id,
    localStatus: "PAID",
    remoteConfirmStatus,
    remoteConfirmError: params.errorMessage,
    remoteStatus: null,
  };
}

function mapRemoteConfirmAttemptResult(status: MarkPaidAndConfirmResult["remoteConfirmStatus"]) {
  switch (status) {
    case "CONFIRMED":
      return "SUCCESS";
    case "PENDING":
      return "PENDING";
    case "FAILED":
      return "ERROR";
    case "ERROR":
      return "ERROR";
    default:
      return "ERROR";
  }
}
