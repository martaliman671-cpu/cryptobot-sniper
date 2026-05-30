import { confirmPayment, fetchOrderDetails } from "@/services/providers/cryptobot/provider";
import type { CryptoBotRuntimeMode } from "@/services/providers/cryptobot/types";

const REMOTE_SUCCESS_STATUSES = new Set(["completed", "paid", "success"]);
const CONFIRM_RETRY_DELAYS_MS = [1500, 3000];
const REMOTE_CONFIRM_TIMEOUT_MS = 120_000;

type ConfirmPhase =
  | "PRECHECK"
  | "PRECHECK_NO_BROWSER_SESSION"
  | "PRECHECK_TIMEOUT"
  | "ENQUEUED"
  | "START"
  | "FETCH_DETAILS_START"
  | "FETCH_DETAILS_OK"
  | "FETCH_DETAILS_ERROR"
  | "CONFIRM_ATTEMPT_START"
  | "CONFIRM_ATTEMPT_OK"
  | "CONFIRM_ATTEMPT_ERROR"
  | "RECHECK_START"
  | "RECHECK_OK"
  | "RECHECK_ERROR"
  | "FINAL";

interface PhaseLog {
  phase: ConfirmPhase;
  ms: number;
  sourceConnectionId: string;
  externalOrderId: string;
  caughtOrderId?: string;
  detail?: string;
}

function logPhase(phases: PhaseLog[], phase: PhaseLog): void {
  phases.push(phase);
}

function formatPhasesLog(phases: PhaseLog[]): string {
  if (phases.length === 0) return "";
  const anchor = phases[0].ms;
  const lines = phases.map((p) => {
    const delta = p.ms - anchor;
    return `  phase=${p.phase} deltaMs=${delta} detail=${p.detail ?? ""}`;
  });
  return ["Phases:", ...lines].join("\n    ");
}

export type RemoteConfirmUpdate = {
  remoteConfirmStatus: "CONFIRMED" | "PENDING" | "FAILED";
  remoteConfirmError: string | null;
  localStatus: "PAID" | "SUCCESS";
  remoteStatus: string | null;
};

type BrowserSessionCheck = {
  hasBrowserDebugUrl: boolean;
  hasCaptureNodeId: boolean;
  hasConfirmMethodId: boolean;
  isLiveBrowserMode: boolean;
  canProceed: boolean;
  blockingReason: string | null;
};

export function checkBrowserSession(params: {
  runtimeMode: CryptoBotRuntimeMode | null;
  browserDebugUrl: string | null;
  captureNodeId: string | null;
  confirmMethodId: string | null;
}): BrowserSessionCheck {
  const isLiveBrowserMode = params.runtimeMode === "LIVE_BROWSER_TOKEN";
  const hasBrowserDebugUrl = Boolean(params.browserDebugUrl?.trim());
  const hasCaptureNodeId = Boolean(params.captureNodeId?.trim());
  const hasConfirmMethodId = Boolean(params.confirmMethodId?.trim());

  if (!isLiveBrowserMode) {
    return {
      hasBrowserDebugUrl,
      hasCaptureNodeId,
      hasConfirmMethodId,
      isLiveBrowserMode,
      canProceed: true,
      blockingReason: null,
    };
  }

  if (!hasBrowserDebugUrl) {
    return {
      hasBrowserDebugUrl: false,
      hasCaptureNodeId,
      hasConfirmMethodId,
      isLiveBrowserMode: true,
      canProceed: true,
      blockingReason: "NO_BROWSER_DEBUG_URL: browserDebugUrl не настроен для этого источника. Remote confirm требует live browser сессию.",
    };
  }

  // captureNodeId is optional - if browserDebugUrl is set, we can proceed
  return {
    hasBrowserDebugUrl: true,
    hasCaptureNodeId,
    hasConfirmMethodId,
    isLiveBrowserMode: true,
    canProceed: true,
    blockingReason: null,
  };
}

type RemoteConfirmParams = {
  accessToken: string;
  sourceConnectionId: string;
  runtimeMode: CryptoBotRuntimeMode | null;
  apiBaseUrl: string | null;
  browserDebugUrl: string | null;
  captureNodeId?: string | null;
  timeoutMs: number | null;
  confirmMethodId: string | null;
  externalOrderId: string;
  queuedAt?: number;
};

export async function resolveRemoteConfirmUpdate(
  params: RemoteConfirmParams,
): Promise<RemoteConfirmUpdate> {
  const t0 = Date.now();
  const phases: PhaseLog[] = [];

  // Phase 1: Precheck — verify browser session is available
  const sessionCheck = checkBrowserSession({
    runtimeMode: params.runtimeMode,
    browserDebugUrl: params.browserDebugUrl,
    captureNodeId: params.captureNodeId ?? null,
    confirmMethodId: params.confirmMethodId,
  });

  logPhase(phases, {
    phase: "PRECHECK",
    ms: t0,
    sourceConnectionId: params.sourceConnectionId,
    externalOrderId: params.externalOrderId,
    detail: `liveBrowser=${sessionCheck.isLiveBrowserMode} hasBrowserUrl=${sessionCheck.hasBrowserDebugUrl} hasNodeId=${sessionCheck.hasCaptureNodeId} hasMethodId=${sessionCheck.hasConfirmMethodId}`,
  });

  console.log(
    `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_CONFIRM_PRECHECK externalOrderId=${params.externalOrderId} liveBrowser=${sessionCheck.isLiveBrowserMode} hasBrowserUrl=${sessionCheck.hasBrowserDebugUrl} hasCaptureNodeId=${sessionCheck.hasCaptureNodeId} canProceed=${sessionCheck.canProceed}`,
  );

  if (!sessionCheck.canProceed) {
    logPhase(phases, {
      phase: "PRECHECK_NO_BROWSER_SESSION",
      ms: Date.now(),
      sourceConnectionId: params.sourceConnectionId,
      externalOrderId: params.externalOrderId,
      detail: sessionCheck.blockingReason ?? "unknown",
    });

    console.warn(
      `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_CONFIRM_FAILED_NO_BROWSER_SESSION externalOrderId=${params.externalOrderId} reason=${sessionCheck.blockingReason}`,
    );

    return {
      remoteConfirmStatus: "FAILED",
      remoteConfirmError: sessionCheck.blockingReason ?? "Browser session not available",
      localStatus: "PAID",
      remoteStatus: null,
    };
  }

  // Phase 2: Check if this confirm has been queued too long
  if (params.queuedAt) {
    const queuedDuration = Date.now() - params.queuedAt;
    if (queuedDuration > REMOTE_CONFIRM_TIMEOUT_MS) {
      logPhase(phases, {
        phase: "PRECHECK_TIMEOUT",
        ms: Date.now(),
        sourceConnectionId: params.sourceConnectionId,
        externalOrderId: params.externalOrderId,
        detail: `queuedFor=${queuedDuration}ms timeout=${REMOTE_CONFIRM_TIMEOUT_MS}ms`,
      });

      console.warn(
        `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_CONFIRM_FAILED_TIMEOUT externalOrderId=${params.externalOrderId} queuedForMs=${queuedDuration} timeoutMs=${REMOTE_CONFIRM_TIMEOUT_MS}`,
      );

      return {
        remoteConfirmStatus: "FAILED",
        remoteConfirmError: `REMOTE_CONFIRM_TIMEOUT: подтверждение не выполнено за ${Math.round(REMOTE_CONFIRM_TIMEOUT_MS / 1000)}с. Browser session недоступна или worker не отвечает.`,
        localStatus: "PAID",
        remoteStatus: null,
      };
    }
  }

  logPhase(phases, {
    phase: "ENQUEUED",
    ms: Date.now(),
    sourceConnectionId: params.sourceConnectionId,
    externalOrderId: params.externalOrderId,
  });

  console.log(
    `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_CONFIRM_ENQUEUED externalOrderId=${params.externalOrderId} confirmMethodId=${formatConfirmMethodIdForLog(params.confirmMethodId)} t0Ms=0`,
  );

  logPhase(phases, {
    phase: "START",
    ms: Date.now(),
    sourceConnectionId: params.sourceConnectionId,
    externalOrderId: params.externalOrderId,
  });

  console.log(
    `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_CONFIRM_START externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0}`,
  );

  let confirmMethodId = normalizeConfirmMethodId(params.confirmMethodId);

  if (!confirmMethodId) {
    logPhase(phases, {
      phase: "FETCH_DETAILS_START",
      ms: Date.now(),
      sourceConnectionId: params.sourceConnectionId,
      externalOrderId: params.externalOrderId,
    });

    console.log(
      `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_CONFIRM_FETCH_START externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0}`,
    );

    const remoteDetails = await fetchRemoteDetails(params);

    if (!remoteDetails.remoteStatus) {
      logPhase(phases, {
        phase: "FETCH_DETAILS_ERROR",
        ms: Date.now(),
        sourceConnectionId: params.sourceConnectionId,
        externalOrderId: params.externalOrderId,
        detail: "no_status",
      });

      console.log(
        `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_CONFIRM_FETCH_ERROR externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0} detail=no_remote_status`,
      );
    } else {
      logPhase(phases, {
        phase: "FETCH_DETAILS_OK",
        ms: Date.now(),
        sourceConnectionId: params.sourceConnectionId,
        externalOrderId: params.externalOrderId,
        detail: remoteDetails.remoteStatus,
      });

      console.log(
        `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_CONFIRM_FETCH_OK externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0} remoteStatus=${remoteDetails.remoteStatus}`,
      );

      if (REMOTE_SUCCESS_STATUSES.has(remoteDetails.remoteStatus)) {
        logPhase(phases, {
          phase: "FINAL",
          ms: Date.now(),
          sourceConnectionId: params.sourceConnectionId,
          externalOrderId: params.externalOrderId,
          detail: "CONFIRMED",
        });

        console.log(
          `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_CONFIRM_FINAL externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0} status=CONFIRMED source=FETCH_DETAILS totalMs=${Date.now() - t0}`,
        );
        return {
          remoteConfirmStatus: "CONFIRMED",
          remoteConfirmError: null,
          localStatus: "SUCCESS",
          remoteStatus: remoteDetails.remoteStatus,
        };
      }
    }

    confirmMethodId = normalizeConfirmMethodId(remoteDetails.confirmMethodId);
    if (confirmMethodId) {
      console.log(
        `[remote-confirm] source=${params.sourceConnectionId} phase=USING_REMOTE_METHOD externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0} confirmMethodId=${formatConfirmMethodIdForLog(confirmMethodId)}`,
      );
    }
  }

  for (let attempt = 0; attempt <= CONFIRM_RETRY_DELAYS_MS.length; attempt++) {
    logPhase(phases, {
      phase: "CONFIRM_ATTEMPT_START",
      ms: Date.now(),
      sourceConnectionId: params.sourceConnectionId,
      externalOrderId: params.externalOrderId,
      detail: `attempt=${attempt + 1}`,
    });

    console.log(
      `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_CONFIRM_ATTEMPT externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0} attempt=${attempt + 1} confirmMethodId=${formatConfirmMethodIdForLog(confirmMethodId)}`,
    );

    const confirmRes = await confirmPayment({
      accessToken: params.accessToken,
      sourceConnectionId: params.sourceConnectionId,
      runtimeMode: params.runtimeMode ?? undefined,
      apiBaseUrl: params.apiBaseUrl,
      browserDebugUrl: params.browserDebugUrl,
      timeoutMs: params.timeoutMs,
      confirmMethodId,
      externalOrderId: params.externalOrderId,
    });

    if (confirmRes.ok) {
      logPhase(phases, {
        phase: "CONFIRM_ATTEMPT_OK",
        ms: Date.now(),
        sourceConnectionId: params.sourceConnectionId,
        externalOrderId: params.externalOrderId,
        detail: `attempt=${attempt + 1}`,
      });

      logPhase(phases, {
        phase: "FINAL",
        ms: Date.now(),
        sourceConnectionId: params.sourceConnectionId,
        externalOrderId: params.externalOrderId,
        detail: "CONFIRMED",
      });

      console.log(
        `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_CONFIRM_FINAL externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0} status=CONFIRMED source=CONFIRM_ATTEMPT totalMs=${Date.now() - t0}`,
      );
      return {
        remoteConfirmStatus: "CONFIRMED",
        remoteConfirmError: null,
        localStatus: "SUCCESS",
        remoteStatus: "completed",
      };
    }

    logPhase(phases, {
      phase: "CONFIRM_ATTEMPT_ERROR",
      ms: Date.now(),
      sourceConnectionId: params.sourceConnectionId,
      externalOrderId: params.externalOrderId,
      detail: confirmRes.error?.message ?? "Unknown",
    });

    console.warn(
      `[remote-confirm] source=${params.sourceConnectionId} phase=CONFIRM_ATTEMPT_ERROR externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0} attempt=${attempt + 1} message=${confirmRes.error?.message ?? "Unknown"} kind=${confirmRes.error?.kind} status=${confirmRes.error?.httpStatus ?? "n/a"}`,
    );

    if (isInvalidMethodError(confirmRes.error?.message)) {
      console.warn(
        `[remote-confirm] source=${params.sourceConnectionId} phase=INVALID_METHOD externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0} attempt=${attempt + 1}`,
      );

      logPhase(phases, {
        phase: "RECHECK_START",
        ms: Date.now(),
        sourceConnectionId: params.sourceConnectionId,
        externalOrderId: params.externalOrderId,
        detail: "invalid_method",
      });

      console.log(
        `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_CONFIRM_RECHECK_START externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0} reason=invalid_method`,
      );

      const remoteDetails = await fetchRemoteDetails(params);

      if (!remoteDetails.remoteStatus) {
        logPhase(phases, {
          phase: "RECHECK_ERROR",
          ms: Date.now(),
          sourceConnectionId: params.sourceConnectionId,
          externalOrderId: params.externalOrderId,
          detail: "no_status",
        });

        console.log(
          `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_CONFIRM_RECHECK_ERROR externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0} detail=no_remote_status`,
        );
      } else {
        logPhase(phases, {
          phase: "RECHECK_OK",
          ms: Date.now(),
          sourceConnectionId: params.sourceConnectionId,
          externalOrderId: params.externalOrderId,
          detail: remoteDetails.remoteStatus,
        });

        console.log(
          `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_CONFIRM_RECHECK_OK externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0} remoteStatus=${remoteDetails.remoteStatus}`,
        );

        if (REMOTE_SUCCESS_STATUSES.has(remoteDetails.remoteStatus)) {
          logPhase(phases, {
            phase: "FINAL",
            ms: Date.now(),
            sourceConnectionId: params.sourceConnectionId,
            externalOrderId: params.externalOrderId,
            detail: "CONFIRMED",
          });

          console.log(
            `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_CONFIRM_FINAL externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0} status=CONFIRMED source=RECHECK totalMs=${Date.now() - t0}`,
          );
          return {
            remoteConfirmStatus: "CONFIRMED",
            remoteConfirmError: null,
            localStatus: "SUCCESS",
            remoteStatus: remoteDetails.remoteStatus,
          };
        }
      }

      if (remoteDetails.confirmMethodId && remoteDetails.confirmMethodId !== confirmMethodId) {
        confirmMethodId = remoteDetails.confirmMethodId;
        console.log(
          `[remote-confirm] source=${params.sourceConnectionId} phase=RETRY_WITH_REMOTE_METHOD externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0} confirmMethodId=${formatConfirmMethodIdForLog(confirmMethodId)}`,
        );

        logPhase(phases, {
          phase: "CONFIRM_ATTEMPT_START",
          ms: Date.now(),
          sourceConnectionId: params.sourceConnectionId,
          externalOrderId: params.externalOrderId,
          detail: "retry_with_new_method",
        });

        console.log(
          `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_CONFIRM_ATTEMPT externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0} attempt=${attempt + 1} confirmMethodId=${formatConfirmMethodIdForLog(confirmMethodId)} retriedMethod=true`,
        );

        const retryRes = await confirmPayment({
          accessToken: params.accessToken,
          sourceConnectionId: params.sourceConnectionId,
          runtimeMode: params.runtimeMode ?? undefined,
          apiBaseUrl: params.apiBaseUrl,
          browserDebugUrl: params.browserDebugUrl,
          timeoutMs: params.timeoutMs,
          confirmMethodId,
          externalOrderId: params.externalOrderId,
        });

        if (retryRes.ok) {
          logPhase(phases, {
            phase: "FINAL",
            ms: Date.now(),
            sourceConnectionId: params.sourceConnectionId,
            externalOrderId: params.externalOrderId,
            detail: "CONFIRMED",
          });

          console.log(
            `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_CONFIRM_FINAL externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0} status=CONFIRMED source=RETRY_CONFIRM totalMs=${Date.now() - t0}`,
          );
          return {
            remoteConfirmStatus: "CONFIRMED",
            remoteConfirmError: null,
            localStatus: "SUCCESS",
            remoteStatus: remoteDetails.remoteStatus ?? "completed",
          };
        }

        if (isInvalidStatusErrorMessage(retryRes.error?.message)) {
          console.warn(
            `[remote-confirm] source=${params.sourceConnectionId} phase=INVALID_STATUS_RECHECK externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0} attempt=${attempt + 1} retriedMethod=true`,
          );

          logPhase(phases, {
            phase: "RECHECK_START",
            ms: Date.now(),
            sourceConnectionId: params.sourceConnectionId,
            externalOrderId: params.externalOrderId,
            detail: "retry_invalid_status",
          });

          console.log(
            `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_CONFIRM_RECHECK_START externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0} reason=retry_invalid_status`,
          );

          const confirmedDetails = await fetchRemoteDetails(params);

          if (!confirmedDetails.remoteStatus) {
            logPhase(phases, {
              phase: "RECHECK_ERROR",
              ms: Date.now(),
              sourceConnectionId: params.sourceConnectionId,
              externalOrderId: params.externalOrderId,
              detail: "no_status",
            });

            console.log(
              `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_CONFIRM_RECHECK_ERROR externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0} detail=no_remote_status`,
            );
          } else {
            logPhase(phases, {
              phase: "RECHECK_OK",
              ms: Date.now(),
              sourceConnectionId: params.sourceConnectionId,
              externalOrderId: params.externalOrderId,
              detail: confirmedDetails.remoteStatus,
            });

            console.log(
              `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_CONFIRM_RECHECK_OK externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0} remoteStatus=${confirmedDetails.remoteStatus}`,
            );

            if (REMOTE_SUCCESS_STATUSES.has(confirmedDetails.remoteStatus)) {
              logPhase(phases, {
                phase: "FINAL",
                ms: Date.now(),
                sourceConnectionId: params.sourceConnectionId,
                externalOrderId: params.externalOrderId,
                detail: "CONFIRMED",
              });

              console.log(
                `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_CONFIRM_FINAL externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0} status=CONFIRMED source=RETRY_RECHECK totalMs=${Date.now() - t0}`,
              );
              return {
                remoteConfirmStatus: "CONFIRMED",
                remoteConfirmError: null,
                localStatus: "SUCCESS",
                remoteStatus: confirmedDetails.remoteStatus,
              };
            }
          }
        }

        logPhase(phases, {
          phase: "FINAL",
          ms: Date.now(),
          sourceConnectionId: params.sourceConnectionId,
          externalOrderId: params.externalOrderId,
          detail: "FAILED",
        });

        console.warn(
          `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_CONFIRM_FINAL externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0} status=FAILED source=RETRY_CONFIRM_ERROR totalMs=${Date.now() - t0} message=${retryRes.error?.message ?? confirmRes.error?.message ?? "Unknown"}`,
        );
        return {
          remoteConfirmStatus: "FAILED",
          remoteConfirmError: retryRes.error?.message ?? confirmRes.error?.message ?? "Unknown",
          localStatus: "PAID",
          remoteStatus: remoteDetails.remoteStatus,
        };
      }

      logPhase(phases, {
        phase: "FINAL",
        ms: Date.now(),
        sourceConnectionId: params.sourceConnectionId,
        externalOrderId: params.externalOrderId,
        detail: "FAILED",
      });

      console.warn(
        `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_CONFIRM_FINAL externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0} status=FAILED source=INVALID_METHOD totalMs=${Date.now() - t0} message=${confirmRes.error?.message ?? "Unknown"}`,
      );
      return {
        remoteConfirmStatus: "FAILED",
        remoteConfirmError: confirmRes.error?.message ?? "Unknown",
        localStatus: "PAID",
        remoteStatus: remoteDetails.remoteStatus,
      };
    }

    if (isInvalidStatusErrorMessage(confirmRes.error?.message)) {
      console.warn(
        `[remote-confirm] source=${params.sourceConnectionId} phase=INVALID_STATUS_RECHECK externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0} attempt=${attempt + 1}`,
      );

      logPhase(phases, {
        phase: "RECHECK_START",
        ms: Date.now(),
        sourceConnectionId: params.sourceConnectionId,
        externalOrderId: params.externalOrderId,
        detail: "invalid_status",
      });

      console.log(
        `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_CONFIRM_RECHECK_START externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0} reason=invalid_status`,
      );

      const remoteStatus = await fetchRemoteStatus(params);

      if (!remoteStatus) {
        logPhase(phases, {
          phase: "RECHECK_ERROR",
          ms: Date.now(),
          sourceConnectionId: params.sourceConnectionId,
          externalOrderId: params.externalOrderId,
          detail: "no_status",
        });

        console.log(
          `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_CONFIRM_RECHECK_ERROR externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0} detail=no_remote_status`,
        );
      } else {
        logPhase(phases, {
          phase: "RECHECK_OK",
          ms: Date.now(),
          sourceConnectionId: params.sourceConnectionId,
          externalOrderId: params.externalOrderId,
          detail: remoteStatus,
        });

        console.log(
          `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_CONFIRM_RECHECK_OK externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0} remoteStatus=${remoteStatus}`,
        );

        if (REMOTE_SUCCESS_STATUSES.has(remoteStatus)) {
          logPhase(phases, {
            phase: "FINAL",
            ms: Date.now(),
            sourceConnectionId: params.sourceConnectionId,
            externalOrderId: params.externalOrderId,
            detail: "CONFIRMED",
          });

          console.log(
            `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_CONFIRM_FINAL externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0} status=CONFIRMED source=STATUS_RECHECK totalMs=${Date.now() - t0}`,
          );
          return {
            remoteConfirmStatus: "CONFIRMED",
            remoteConfirmError: null,
            localStatus: "SUCCESS",
            remoteStatus,
          };
        }
      }

      logPhase(phases, {
        phase: "FINAL",
        ms: Date.now(),
        sourceConnectionId: params.sourceConnectionId,
        externalOrderId: params.externalOrderId,
        detail: "FAILED",
      });

      console.warn(
        `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_CONFIRM_FINAL externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0} status=FAILED source=INVALID_STATUS totalMs=${Date.now() - t0} message=${confirmRes.error?.message ?? "Unknown"}`,
      );
      return {
        remoteConfirmStatus: "FAILED",
        remoteConfirmError: confirmRes.error?.message ?? "Unknown",
        localStatus: "PAID",
        remoteStatus,
      };
    }

    if (!isRetryableNotPaidError(confirmRes.error?.message)) {
      console.warn(
        `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_CONFIRM_FINAL externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0} status=FAILED source=NON_RETRYABLE totalMs=${Date.now() - t0} attempt=${attempt + 1} message=${confirmRes.error?.message ?? "Unknown"}`,
      );
      return {
        remoteConfirmStatus: "FAILED",
        remoteConfirmError: confirmRes.error?.message ?? "Unknown",
        localStatus: "PAID",
        remoteStatus: null,
      };
    }

    logPhase(phases, {
      phase: "RECHECK_START",
      ms: Date.now(),
      sourceConnectionId: params.sourceConnectionId,
      externalOrderId: params.externalOrderId,
      detail: "not_paid_retry",
    });

    console.log(
      `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_CONFIRM_RECHECK_START externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0} reason=not_paid`,
    );

    const remoteStatus = await fetchRemoteStatus(params);

    if (!remoteStatus) {
      logPhase(phases, {
        phase: "RECHECK_ERROR",
        ms: Date.now(),
        sourceConnectionId: params.sourceConnectionId,
        externalOrderId: params.externalOrderId,
        detail: "no_status",
      });

      console.log(
        `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_CONFIRM_RECHECK_ERROR externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0} detail=no_remote_status`,
      );
    } else {
      logPhase(phases, {
        phase: "RECHECK_OK",
        ms: Date.now(),
        sourceConnectionId: params.sourceConnectionId,
        externalOrderId: params.externalOrderId,
        detail: remoteStatus,
      });

      console.log(
        `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_CONFIRM_RECHECK_OK externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0} remoteStatus=${remoteStatus}`,
      );

      if (REMOTE_SUCCESS_STATUSES.has(remoteStatus)) {
        logPhase(phases, {
          phase: "FINAL",
          ms: Date.now(),
          sourceConnectionId: params.sourceConnectionId,
          externalOrderId: params.externalOrderId,
          detail: "CONFIRMED",
        });

        console.log(
          `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_CONFIRM_FINAL externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0} status=CONFIRMED source=NOT_PAID_RECHECK totalMs=${Date.now() - t0}`,
        );
        return {
          remoteConfirmStatus: "CONFIRMED",
          remoteConfirmError: null,
          localStatus: "SUCCESS",
          remoteStatus,
        };
      }
    }

    if (attempt < CONFIRM_RETRY_DELAYS_MS.length) {
      const retryDelay = CONFIRM_RETRY_DELAYS_MS[attempt];
      console.warn(
        `[remote-confirm] source=${params.sourceConnectionId} phase=PENDING externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0} attempt=${attempt + 1} remoteStatus=${remoteStatus ?? "n/a"} retryInMs=${retryDelay}`,
      );
      await sleep(retryDelay);
      continue;
    }

    logPhase(phases, {
      phase: "FINAL",
      ms: Date.now(),
      sourceConnectionId: params.sourceConnectionId,
      externalOrderId: params.externalOrderId,
      detail: "PENDING",
    });

    console.log(
      `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_CONFIRM_FINAL externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0} status=PENDING source=MAX_RETRIES totalMs=${Date.now() - t0}`,
    );
    return {
      remoteConfirmStatus: "PENDING",
      remoteConfirmError: "CryptoBot еще не увидел оплату. Повторим подтверждение автоматически.",
      localStatus: "PAID",
      remoteStatus,
    };
  }

  // All retry attempts exhausted — check if we should timeout
  const totalDuration = Date.now() - t0;
  const queuedDuration = params.queuedAt ? Date.now() - params.queuedAt : totalDuration;

  if (queuedDuration > REMOTE_CONFIRM_TIMEOUT_MS) {
    logPhase(phases, {
      phase: "FINAL",
      ms: Date.now(),
      sourceConnectionId: params.sourceConnectionId,
      externalOrderId: params.externalOrderId,
      detail: "FAILED_TIMEOUT",
    });

    console.warn(
      `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_CONFIRM_FAILED_TIMEOUT externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0} queuedForMs=${queuedDuration} timeoutMs=${REMOTE_CONFIRM_TIMEOUT_MS}`,
    );

    return {
      remoteConfirmStatus: "FAILED",
      remoteConfirmError: `REMOTE_CONFIRM_TIMEOUT: подтверждение не выполнено за ${Math.round(REMOTE_CONFIRM_TIMEOUT_MS / 1000)}с. CryptoBot не подтвердил оплату.`,
      localStatus: "PAID",
      remoteStatus: null,
    };
  }

  logPhase(phases, {
    phase: "FINAL",
    ms: Date.now(),
    sourceConnectionId: params.sourceConnectionId,
    externalOrderId: params.externalOrderId,
    detail: "FAILED",
  });

  console.warn(
    `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_CONFIRM_FINAL externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - t0} status=FAILED source=UNKNOWN totalMs=${Date.now() - t0}`,
  );
  return {
    remoteConfirmStatus: "FAILED",
    remoteConfirmError: "Unknown",
    localStatus: "PAID",
    remoteStatus: null,
  };
}

export function shouldRetryRemoteConfirm(order: {
  remoteConfirmStatus?: string | null;
  remoteConfirmError?: string | null;
}) {
  return (
    !order.remoteConfirmStatus ||
    order.remoteConfirmStatus === "PENDING" ||
    order.remoteConfirmStatus === "ERROR" ||
    (order.remoteConfirmStatus === "FAILED" && isRetryableNotPaidError(order.remoteConfirmError))
  );
}

async function fetchRemoteDetails(params: RemoteConfirmParams) {
  const fetchStart = Date.now();
  console.log(
    `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_DETAILS_FETCH externalOrderId=${params.externalOrderId} deltaMs=${fetchStart - Date.now()}`,
  );
  const detailsRes = await fetchOrderDetails({
    accessToken: params.accessToken,
    sourceConnectionId: params.sourceConnectionId,
    runtimeMode: params.runtimeMode ?? undefined,
    apiBaseUrl: params.apiBaseUrl,
    browserDebugUrl: params.browserDebugUrl,
    timeoutMs: params.timeoutMs,
    externalOrderId: params.externalOrderId,
  });

  if (!detailsRes.ok) {
    console.warn(
      `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_DETAILS_ERROR externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - fetchStart} kind=${detailsRes.error.kind} status=${detailsRes.error.httpStatus ?? "n/a"} message=${detailsRes.error.message ?? ""}`,
    );
    return {
      remoteStatus: null as string | null,
      confirmMethodId: null as string | null,
    };
  }

  const remoteStatus = getRemoteStatus(detailsRes.data.details);
  const confirmMethodId = getRemoteConfirmMethodId(detailsRes.data.details);
  console.log(
    `[remote-confirm] source=${params.sourceConnectionId} phase=REMOTE_DETAILS_OK externalOrderId=${params.externalOrderId} deltaMs=${Date.now() - fetchStart} remoteStatus=${remoteStatus ?? "n/a"} confirmMethodId=${formatConfirmMethodIdForLog(confirmMethodId)}`,
  );

  return {
    remoteStatus,
    confirmMethodId,
  };
}

async function fetchRemoteStatus(params: RemoteConfirmParams) {
  const details = await fetchRemoteDetails(params);
  return details.remoteStatus;
}

export function isInvalidStatusErrorMessage(message?: string | null) {
  if (!message) return false;
  const normalized = message.trim().toLowerCase().replace(/\s+/g, "");
  return normalized.includes("invalidstatus");
}

function isRetryableNotPaidError(message?: string | null) {
  if (!message) return false;
  const normalized = message.trim().toLowerCase().replace(/\s+/g, "");
  return normalized.includes("notpaid");
}

function isInvalidMethodError(message?: string | null) {
  if (!message) return false;
  const normalized = message.trim().toLowerCase().replace(/\s+/g, "");
  return normalized.includes("invalidmethod");
}

function getRemoteStatus(details: unknown) {
  if (!details || typeof details !== "object") return null;
  const status = (details as Record<string, unknown>).status;
  if (typeof status !== "string") return null;
  return status.trim().toLowerCase();
}

function getRemoteConfirmMethodId(details: unknown) {
  if (!details || typeof details !== "object") return null;
  const account = (details as Record<string, unknown>).account;
  if (!account || typeof account !== "object") return null;
  const id = (account as Record<string, unknown>).id;
  return typeof id === "string" && id.trim() ? id.trim() : null;
}

async function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatConfirmMethodIdForLog(confirmMethodId: string | null) {
  if (!confirmMethodId) return "n/a";
  if (confirmMethodId.length <= 6) return confirmMethodId;
  return `${confirmMethodId.slice(0, 3)}...${confirmMethodId.slice(-3)}`;
}

export function normalizeConfirmMethodId(confirmMethodId?: string | null) {
  const normalized = confirmMethodId?.trim();
  return normalized ? normalized : null;
}
