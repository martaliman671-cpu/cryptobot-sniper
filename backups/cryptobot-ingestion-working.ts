import { prisma } from "@/lib/db";
import {
  DEFAULT_INGESTION_TICK_MS,
  DEFAULT_MAX_PARALLEL_SOURCE_SYNCS,
  DEFAULT_MAX_REQUESTS_PER_MINUTE_PER_CONNECTION,
} from "@/lib/constants";
import { createHash } from "node:crypto";
import { decryptToken } from "@/lib/crypto";
import { publishNewOrder, publishOrderUpdated } from "@/lib/realtime";
import { consumeImmediateRemoteConfirm, consumeImmediateSourceSync } from "@/services/ingestion-nudges";
import { recordPenaltyEvent } from "@/services/penalty";
import { resolveRemoteConfirmUpdate, shouldRetryRemoteConfirm, checkBrowserSession } from "@/services/remote-confirm";
import { fetchRecentOrders, fetchOrderDetails } from "@/services/providers/cryptobot/provider";
import {
  attemptLiveBrowserTake,
  consumeObservedManualTakeOrderIds,
  type PendingTakeCandidate,
} from "@/services/providers/cryptobot/live-browser";
import { normalizeRemoteOrder } from "@/services/providers/cryptobot/mapper";
import type { SourceConnection } from "@prisma/client";
import type { NormalizedOrder } from "@/services/providers/cryptobot/types";

const SOURCE_LOCK_STALE_MS = 60_000;
const LIVE_BROWSER_DETECT_INTERVAL_MS = 180_000;
const LIVE_HEADLESS_BROWSER_DETECT_INTERVAL_MS = 30_000;
const LIVE_BROWSER_DETECT_TIMEOUT_MS = 1_500;
const MAX_LIVE_TAKE_ATTEMPTS_PER_SYNC = 1;
const LIVE_TOKEN_OWNER_STALE_MS = 15_000;
const REMOTE_CONFIRM_SWEEP_INTERVAL_MS = 5_000;
const MAX_REQUESTS_PER_TICK_PER_SOURCE = Math.max(
  1,
  Math.floor((DEFAULT_MAX_REQUESTS_PER_MINUTE_PER_CONNECTION * DEFAULT_INGESTION_TICK_MS) / 60_000),
);
const RATE_LIMIT_BACKOFF_MS = 10_000;
const liveDetectAtBySource = new Map<string, number>();
const liveTokenOwnerByFingerprint = new Map<string, { sourceConnectionId: string; seenAt: number }>();
const remoteConfirmSweepAtBySource = new Map<string, number>();
const rateLimitBackoffUntilBySource = new Map<string, number>();
const CAPTURE_NODE_ID = (process.env.CAPTURE_NODE_ID ?? "").trim() || null;

async function pause(ms: number) {
  if (ms <= 0) return;
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function withSourceLock<T>(
  source: SourceConnection,
  fn: (locked: SourceConnection) => Promise<T>,
): Promise<T | null> {
  const staleBefore = new Date(Date.now() - SOURCE_LOCK_STALE_MS);
  const updated = await prisma.sourceConnection.updateMany({
    where: {
      id: source.id,
      OR: [
        { isSyncRunning: false },
        { isSyncRunning: true, updatedAt: { lte: staleBefore } },
      ],
    },
    data: { isSyncRunning: true },
  });
  if (updated.count === 0) {
    return null;
  }
  try {
    const fresh = await prisma.sourceConnection.findUnique({ where: { id: source.id } });
    if (!fresh) return null;
    const result = await fn(fresh);
    return result;
  } finally {
    await prisma.sourceConnection.updateMany({
      where: { id: source.id },
      data: { isSyncRunning: false, lastSyncedAt: new Date() },
    });
  }
}

export async function syncAllSourcesTick() {
  const now = new Date();
  const allSources = await prisma.sourceConnection.findMany({
    where: CAPTURE_NODE_ID
      ? {
          isActive: true,
          runtimeMode: "LIVE_BROWSER_TOKEN",
          captureNodeId: CAPTURE_NODE_ID,
          status: { in: ["CONNECTED", "DEGRADED", "STOPPED"] },
          AND: [
            { OR: [{ rateLimitedUntil: null }, { rateLimitedUntil: { lte: now } }] },
            { OR: [{ activeCooldownUntil: null }, { activeCooldownUntil: { lte: now } }] },
          ],
        }
      : {
          isActive: true,
          status: { in: ["CONNECTED", "DEGRADED"] },
          AND: [
            { OR: [{ rateLimitedUntil: null }, { rateLimitedUntil: { lte: now } }] },
            { OR: [{ activeCooldownUntil: null }, { activeCooldownUntil: { lte: now } }] },
          ],
        },
  });
  const sources = allSources.filter(canProcessSourceOnThisNode);
  const limited = sources.slice(0, DEFAULT_MAX_PARALLEL_SOURCE_SYNCS);
  await Promise.all(
    limited.map((s) =>
      withSourceLock(s, (locked) => syncSingleSource(locked)).catch((err) => {
        console.error("syncSingleSource error", err);
      }),
    ),
  );
}

async function syncSingleSource(source: SourceConnection) {
  let accessToken = "";
  try {
    accessToken = await decryptToken(source.accessTokenEnc);
  } catch (error) {
    if (!canUseAttachedBrowserWithoutToken(source)) {
      console.error(`[decrypt] source=${source.id} title="${source.title}"`, error);
      await prisma.sourceConnection.update({
        where: { id: source.id },
        data: {
          requiresTokenRefresh: true,
          lastErrorAt: new Date(),
          lastErrorKind: "DECRYPT_ERROR",
          lastErrorMessage: "Token decrypt failed",
        },
      });
      return;
    }

    console.warn(
      `[decrypt] source=${source.id} title="${source.title}" state=SKIP_TOKEN browserDebugUrl=${source.browserDebugUrl ?? "n/a"}`,
    );
  }

  // ФАЗА A: DETECT
  if (source.runtimeMode === "LIVE_BROWSER_TOKEN") {
    const ownership = claimLiveTokenOwnership({
      sourceConnectionId: source.id,
      accessToken,
      baseUrl: getSourceBaseUrl(source),
    });

    if (!ownership.isOwner) {
      console.warn(
        `[live-owner] source=${source.id} title="${source.title}" state=SKIP_DUPLICATE owner=${ownership.ownerSourceConnectionId}`,
      );
      await maybeRetryPendingRemoteConfirms(source, accessToken);
      return;
    }
  }

  const detectStart = Date.now();
  let normalizedOrders: NormalizedOrder[] = [];
  let nextCursor: string | null | undefined = null;
  const justTakenExternalOrderIds = new Set<string>();
  const observedManualTakeExternalOrderIds = new Set<string>();
  const justTakenCandidates: PendingTakeCandidate[] = [];
  const qrDataByExternalOrderId = new Map<string, string | null>();
  const captureAnchorByExternalOrderId = new Map<string, number>();
  const captureTakeRequestIdByExternalOrderId = new Map<string, string | null>();
  const takeTimings: number[] = [];

  if (source.runtimeMode === "LIVE_BROWSER_TOKEN") {
    const usesAttachedBrowser = Boolean(CAPTURE_NODE_ID && source.browserDebugUrl?.trim());
    for (const externalOrderId of consumeObservedManualTakeOrderIds(source.id)) {
      if (usesAttachedBrowser) {
        observedManualTakeExternalOrderIds.add(externalOrderId);
      }
    }

    for (let attemptIndex = 0; attemptIndex < MAX_LIVE_TAKE_ATTEMPTS_PER_SYNC; attemptIndex += 1) {
      const backoffUntil = rateLimitBackoffUntilBySource.get(source.id);
      if (backoffUntil && Date.now() < backoffUntil) {
        console.log(
          `[live-take] source=${source.id} title="${source.title}" state=RATE_LIMIT_BACKOFF remainingMs=${backoffUntil - Date.now()}`,
        );
        break;
      }

      // Clean up stale rate-limit backoffs
      const now = Date.now();
      rateLimitBackoffUntilBySource.forEach((expires, key) => {
        if (now > expires) rateLimitBackoffUntilBySource.delete(key);
      });

      const takeAttemptStart = Date.now();
      const takeRes = await attemptLiveBrowserTake({
        sourceConnectionId: source.id,
        connection: {
          accessToken,
          runtimeMode: source.runtimeMode,
          apiBaseUrl: source.apiBaseUrl,
          browserDebugUrl: source.browserDebugUrl,
          timeoutMs: source.requestTimeoutMs,
          minTakeAmountRub: source.minTakeAmountRub,
          maxTakeAmountRub: source.maxTakeAmountRub,
        },
      });

      if (!takeRes.ok) {
        const takeMs = Date.now() - takeAttemptStart;
        takeTimings.push(takeMs);

        if (takeRes.error.kind === "RATE_LIMITED") {
          const backoffUntil = Date.now() + RATE_LIMIT_BACKOFF_MS;
          rateLimitBackoffUntilBySource.set(source.id, backoffUntil);
          console.warn(
            `[live-take] source=${source.id} title="${source.title}" state=RATE_LIMIT_BACKOFF_START backoffUntil=${new Date(backoffUntil).toISOString()} reason=RATE_LIMITED backoffMs=${RATE_LIMIT_BACKOFF_MS}`,
          );
        }

        console.error(
          `[live-take] source=${source.id} title="${source.title}" state=ERROR transport=browser-context kind=${takeRes.error.kind} status=${takeRes.error.httpStatus ?? "n/a"} message=${takeRes.error.message ?? ""} takeMs=${takeMs}`,
        );
        await prisma.processingAttempt.create({
          data: {
            workspaceId: source.workspaceId,
            sourceConnectionId: source.id,
            attemptType: "TAKE",
            result: "ERROR",
            errorCode: String(takeRes.error.httpStatus ?? takeRes.error.kind),
            errorMessage: takeRes.error.message ?? null,
          },
        });
        break;
      }

      if (takeRes.state === "COOLDOWN") {
        console.warn(
          `[live-take] source=${source.id} title="${source.title}" state=COOLDOWN transport=browser-context until=${takeRes.cooldownUntil?.toISOString() ?? "unknown"} queueDepth=${takeRes.metrics.queueDepthBeforeTake} waitMs=${takeRes.metrics.candidateWaitMs}`,
        );
        await prisma.sourceConnection.update({
          where: { id: source.id },
          data: { activeCooldownUntil: takeRes.cooldownUntil ?? new Date(Date.now() + INGESTION_TICK_MS) },
        });
        break;
      }

      if (takeRes.state === "TAKEN") {
        const hotPathStart = Date.now();
        let hotPathPrev = Date.now();
        const hotPathLog = (phase: string, extra: Record<string, string | number | null | undefined>) => {
          const now = Date.now();
          const deltaMs = now - hotPathPrev;
          const totalMs = now - hotPathStart;
          hotPathPrev = now;
          const parts = [
            `[hot-path] source=${source.id}`,
            `phase=${phase}`,
            `externalOrderId=${takeRes.externalOrderId ?? "n/a"}`,
            `takeRequestId=${takeRes.takeRequestId ?? "n/a"}`,
            `deltaMs=${deltaMs}`,
            `totalMs=${totalMs}`,
            ...Object.entries(extra).map(([k, v]) => `${k}=${v ?? "n/a"}`),
          ];
          console.log(parts.join(" "));
        };

        const chainAnchorMs = takeRes.candidate?.queuedAt ?? Date.now();
        let chainPrevMs = Date.now();
        const logCapture = (phase: string, extra: Record<string, string | number | null | undefined>) => {
          const now = Date.now();
          const deltaMs = now - chainPrevMs;
          chainPrevMs = now;
          const sinceSocketMs = now - chainAnchorMs;
          const parts = [
            `[live-capture] source=${source.id}`,
            `phase=${phase}`,
            `takeRequestId=${takeRes.takeRequestId ?? "n/a"}`,
            `externalOrderId=${takeRes.externalOrderId ?? "n/a"}`,
            `deltaMs=${deltaMs}`,
            `sinceSocketMs=${sinceSocketMs}`,
            ...Object.entries(extra).map(([k, v]) => `${k}=${v ?? "n/a"}`),
          ];
          console.log(parts.join(" "));
        };

        console.log(
          `[live-take] source=${source.id} title="${source.title}" state=TAKEN transport=browser-context externalOrderId=${takeRes.externalOrderId ?? "n/a"} takeRequestId=${takeRes.takeRequestId ?? "n/a"} brand=${takeRes.candidate?.brandName ?? "n/a"} amount=${takeRes.candidate?.amountFiat ?? "n/a"} queueDepth=${takeRes.metrics.queueDepthBeforeTake} waitMs=${takeRes.metrics.candidateWaitMs} queuedAgeMs=${takeRes.metrics.queuedAgeMs ?? "n/a"} requestMs=${takeRes.metrics.requestDurationMs ?? "n/a"} totalLatencyMs=${takeRes.metrics.totalTakeLatencyMs ?? "n/a"}`,
        );

        hotPathLog("CANDIDATE_TAKEN", {
          queueDepth: takeRes.metrics.queueDepthBeforeTake,
          candidateWaitMs: takeRes.metrics.candidateWaitMs,
          requestMs: takeRes.metrics.requestDurationMs ?? "n/a",
          totalLatencyMs: takeRes.metrics.totalTakeLatencyMs ?? "n/a",
        });

        chainPrevMs = Date.now();
        if (takeRes.externalOrderId) {
          captureAnchorByExternalOrderId.set(takeRes.externalOrderId, chainAnchorMs);
          captureTakeRequestIdByExternalOrderId.set(takeRes.externalOrderId, takeRes.takeRequestId ?? null);
          justTakenExternalOrderIds.add(takeRes.externalOrderId);
          try {
            const placeholder = await persistClaimedPlaceholderOrder({
              source,
              externalOrderId: takeRes.externalOrderId,
              candidate: takeRes.candidate ?? null,
            });

            hotPathLog("DB_PLACEHOLDER_CREATED", {
              caughtOrderId: placeholder.caughtOrderId,
              incomingOrderId: placeholder.incomingOrderId,
              dbAction: placeholder.dbAction,
            });

            console.log(
              `[live-order] source=${source.id} title="${source.title}" state=DB_CLAIMED externalOrderId=${takeRes.externalOrderId} incomingOrderId=${placeholder.incomingOrderId} caughtOrderId=${placeholder.caughtOrderId} action=${placeholder.dbAction} amount=${placeholder.amount} currency=${placeholder.currency}`,
            );
            logCapture("DB_CLAIMED", {
              caughtOrderId: placeholder.caughtOrderId,
              incomingOrderId: placeholder.incomingOrderId,
              dbAction: placeholder.dbAction,
            });
            if (placeholder.uiEvent !== "none") {
              hotPathLog("REALTIME_PUSH_START", { uiEvent: placeholder.uiEvent });

              console.log(
                `[live-order] source=${source.id} title="${source.title}" state=UI_CLAIMED externalOrderId=${takeRes.externalOrderId} caughtOrderId=${placeholder.caughtOrderId} event=${placeholder.uiEvent}`,
              );
              logCapture("UI_CLAIMED", { uiEvent: placeholder.uiEvent, caughtOrderId: placeholder.caughtOrderId });
              publishNewOrder(source.workspaceId, placeholder.caughtOrderId, source.id);

              hotPathLog("REALTIME_PUSH_OK", { caughtOrderId: placeholder.caughtOrderId });
              logCapture("REALTIME_PUSH_OK", { caughtOrderId: placeholder.caughtOrderId });
            }
            await prisma.processingAttempt.create({
              data: {
                workspaceId: source.workspaceId,
                sourceConnectionId: source.id,
                incomingOrderId: placeholder.incomingOrderId,
                caughtOrderId: placeholder.caughtOrderId,
                attemptType: "TAKE_PERSIST",
                result: "SUCCESS",
                payload: {
                  externalOrderId: takeRes.externalOrderId,
                  takeRequestId: takeRes.takeRequestId ?? null,
                  dbAction: placeholder.dbAction,
                  uiEvent: placeholder.uiEvent,
                },
              },
            });
          } catch (error) {
            console.error(
              `[live-order] source=${source.id} title="${source.title}" state=ERROR stage=TAKE_PERSIST externalOrderId=${takeRes.externalOrderId} message=${error instanceof Error ? error.message : "Unknown persist error"}`,
            );
            await prisma.processingAttempt.create({
              data: {
                workspaceId: source.workspaceId,
                sourceConnectionId: source.id,
                attemptType: "TAKE_PERSIST",
                result: "ERROR",
                errorCode: "PLACEHOLDER_PERSIST_FAILED",
                errorMessage: error instanceof Error ? error.message : "Unknown persist error",
                payload: {
                  externalOrderId: takeRes.externalOrderId,
                  takeRequestId: takeRes.takeRequestId ?? null,
                },
              },
            });
          }
        } else {
          console.warn(
            `[live-take] source=${source.id} title="${source.title}" state=ERROR transport=browser-context reason=MISSING_ORDER_ID takeRequestId=${takeRes.takeRequestId ?? "n/a"}`,
          );
        }
        if (takeRes.candidate) {
          justTakenCandidates.push(takeRes.candidate);
        }
        await prisma.sourceConnection.update({
          where: { id: source.id },
          data: {
            lastOrderExternalId: takeRes.externalOrderId ?? source.lastOrderExternalId,
            activeCooldownUntil: null,
          },
        });
        await prisma.processingAttempt.create({
          data: {
            workspaceId: source.workspaceId,
            sourceConnectionId: source.id,
            attemptType: "TAKE",
            result: "SUCCESS",
            payload: {
              externalOrderId: takeRes.externalOrderId ?? null,
              takeRequestId: takeRes.takeRequestId ?? null,
              candidate: takeRes.candidate
                ? {
                    provider: takeRes.candidate.provider ?? null,
                    brandName: takeRes.candidate.brandName ?? null,
                    amountFiat: takeRes.candidate.amountFiat ?? null,
                    payload: takeRes.candidate.payload ?? null,
                  }
                : null,
              metrics: takeRes.metrics,
            },
          },
        });
        break;
      }

      if (takeRes.state === "MISSED") {
        console.log(
          `[live-take] source=${source.id} title="${source.title}" state=MISSED transport=browser-context takeRequestId=${takeRes.takeRequestId ?? "n/a"} queueDepth=${takeRes.metrics.queueDepthBeforeTake} waitMs=${takeRes.metrics.candidateWaitMs} queuedAgeMs=${takeRes.metrics.queuedAgeMs ?? "n/a"} requestMs=${takeRes.metrics.requestDurationMs ?? "n/a"} totalLatencyMs=${takeRes.metrics.totalTakeLatencyMs ?? "n/a"} throttleSkipMs=${takeRes.metrics.throttleSkipMs ?? "n/a"}`,
        );

        const shouldRetryImmediately =
          attemptIndex + 1 < MAX_LIVE_TAKE_ATTEMPTS_PER_SYNC &&
          takeRes.metrics.queueDepthBeforeTake > 1;
        if (!shouldRetryImmediately) {
          break;
        }

        await pause(takeRes.metrics.throttleSkipMs ?? 0);
        continue;
      }

      break;
    }
  }

  const requestedImmediateSync = consumeImmediateSourceSync(source.id);
  const shouldRunDetectPhase =
    requestedImmediateSync ||
    source.runtimeMode !== "LIVE_BROWSER_TOKEN" ||
    shouldRunScheduledLiveDetect(
      source.id,
      source.browserDebugUrl?.trim() ? LIVE_BROWSER_DETECT_INTERVAL_MS : LIVE_HEADLESS_BROWSER_DETECT_INTERVAL_MS,
    );

  const immediateExternalOrderIds = new Set([
    ...Array.from(observedManualTakeExternalOrderIds),
    ...Array.from(justTakenExternalOrderIds),
  ]);

  if (source.runtimeMode === "LIVE_BROWSER_TOKEN" && immediateExternalOrderIds.size > 0) {
    for (const externalOrderId of Array.from(immediateExternalOrderIds)) {
      if (observedManualTakeExternalOrderIds.has(externalOrderId) && !justTakenExternalOrderIds.has(externalOrderId)) {
        try {
          const placeholder = await persistClaimedPlaceholderOrder({
            source,
            externalOrderId,
            observedManualTake: true,
          });
          console.log(
            `[live-order] source=${source.id} title="${source.title}" state=DB_CLAIMED externalOrderId=${externalOrderId} incomingOrderId=${placeholder.incomingOrderId} caughtOrderId=${placeholder.caughtOrderId} action=${placeholder.dbAction} amount=${placeholder.amount} currency=${placeholder.currency} observedManualTake=true`,
          );
          if (placeholder.uiEvent !== "none") {
            console.log(
              `[live-order] source=${source.id} title="${source.title}" state=UI_CLAIMED externalOrderId=${externalOrderId} caughtOrderId=${placeholder.caughtOrderId} event=${placeholder.uiEvent} observedManualTake=true`,
            );
            publishNewOrder(source.workspaceId, placeholder.caughtOrderId, source.id);
          }
        } catch (error) {
          console.error(
            `[live-order] source=${source.id} title="${source.title}" state=ERROR stage=MANUAL_TAKE_PERSIST externalOrderId=${externalOrderId} message=${error instanceof Error ? error.message : "Unknown persist error"}`,
          );
        }
      }

      const detailsAnchorMs = captureAnchorByExternalOrderId.get(externalOrderId) ?? Date.now();
      const detailsTakeRequestId = captureTakeRequestIdByExternalOrderId.get(externalOrderId) ?? "n/a";
      const detailsFetchStart = Date.now();
      console.log(
        `[live-details] source=${source.id} title="${source.title}" state=FETCH externalOrderId=${externalOrderId} transport=browser-context reason=immediate_take`,
      );
      console.log(
        `[live-capture] source=${source.id} phase=DETAILS_FETCH_START externalOrderId=${externalOrderId} takeRequestId=${detailsTakeRequestId} sinceSocketMs=${detailsFetchStart - detailsAnchorMs}`,
      );
      const detailsRes = await fetchOrderDetails({
        accessToken,
        sourceConnectionId: source.id,
        runtimeMode: source.runtimeMode,
        apiBaseUrl: source.apiBaseUrl,
        browserDebugUrl: source.browserDebugUrl,
        timeoutMs: source.requestTimeoutMs,
        minTakeAmountRub: source.minTakeAmountRub,
        maxTakeAmountRub: source.maxTakeAmountRub,
        externalOrderId,
      });

      if (!detailsRes.ok) {
        const detailsErrAt = Date.now();
        console.warn(
          `[live-details] source=${source.id} title="${source.title}" state=ERROR externalOrderId=${externalOrderId} transport=browser-context kind=${detailsRes.error.kind} status=${detailsRes.error.httpStatus ?? "n/a"} message=${detailsRes.error.message ?? ""}`,
        );
        console.warn(
          `[live-capture] source=${source.id} phase=DETAILS_FETCH_ERROR externalOrderId=${externalOrderId} takeRequestId=${detailsTakeRequestId} fetchMs=${detailsErrAt - detailsFetchStart} sinceSocketMs=${detailsErrAt - detailsAnchorMs}`,
        );
        await prisma.processingAttempt.create({
          data: {
            workspaceId: source.workspaceId,
            sourceConnectionId: source.id,
            attemptType: "TAKE_ENRICH",
            result: "ERROR",
            errorCode: String(detailsRes.error.httpStatus ?? detailsRes.error.kind),
            errorMessage: detailsRes.error.message ?? null,
            payload: { externalOrderId },
          },
        });
        continue;
      }

      qrDataByExternalOrderId.set(externalOrderId, detailsRes.data.qrData);
      normalizedOrders.unshift(normalizeRemoteOrder(detailsRes.data.details));
      const detailsOkAt = Date.now();
      console.log(
        `[live-details] source=${source.id} title="${source.title}" state=SUCCESS externalOrderId=${externalOrderId} transport=browser-context hasQr=${Boolean(detailsRes.data.qrData)}`,
      );
      console.log(
        `[live-capture] source=${source.id} phase=DETAILS_FETCH_OK externalOrderId=${externalOrderId} takeRequestId=${detailsTakeRequestId} fetchMs=${detailsOkAt - detailsFetchStart} sinceSocketMs=${detailsOkAt - detailsAnchorMs}`,
      );
      await prisma.processingAttempt.create({
        data: {
          workspaceId: source.workspaceId,
          sourceConnectionId: source.id,
          attemptType: "TAKE_ENRICH",
          result: "SUCCESS",
          payload: {
            externalOrderId,
            hasQr: Boolean(detailsRes.data.qrData),
            observedManualTake: observedManualTakeExternalOrderIds.has(externalOrderId),
          },
        },
      });
    }

    nextCursor = source.lastCursor;
    liveDetectAtBySource.set(source.id, Date.now());
  } else if (shouldRunDetectPhase) {
    const detectRes = await fetchRecentOrders({
      accessToken,
      sourceConnectionId: source.id,
      runtimeMode: source.runtimeMode,
      apiBaseUrl: source.apiBaseUrl,
      browserDebugUrl: source.browserDebugUrl,
      timeoutMs:
        source.runtimeMode === "LIVE_BROWSER_TOKEN" && source.browserDebugUrl
          ? Math.min(source.requestTimeoutMs ?? LIVE_BROWSER_DETECT_TIMEOUT_MS, LIVE_BROWSER_DETECT_TIMEOUT_MS)
          : source.requestTimeoutMs,
      minTakeAmountRub: source.minTakeAmountRub,
      maxTakeAmountRub: source.maxTakeAmountRub,
      cursor: source.lastCursor,
      limit: 20,
    });

    if (!detectRes.ok) {
      const err = detectRes.error;
      const is401or501 = err.httpStatus === 401 || err.httpStatus === 501;
      const rateLimitedUntil = err.kind === "RATE_LIMITED" && (err as any).rateLimitedUntilMs
        ? new Date((err as any).rateLimitedUntilMs)
        : null;
      const requiresRefresh = is401or501 || (err.requiresTokenRefresh ?? false);
      await prisma.sourceConnection.update({
        where: { id: source.id },
        data: {
          lastErrorAt: new Date(),
          lastHttpStatus: err.httpStatus ?? null,
          lastErrorKind: err.kind,
          lastErrorMessage: err.message ?? null,
          errorCount: { increment: 1 },
          requiresTokenRefresh: requiresRefresh,
          status: err.kind === "UNAUTHORIZED" ? "DEGRADED" : source.status,
          ...(rateLimitedUntil && { rateLimitedUntil }),
        },
      });
      if (requiresRefresh) {
        await recordPenaltyEvent({
          workspaceId: source.workspaceId,
          type: "TOKEN_REFRESH_REQUIRED",
          severity: "MEDIUM",
          sourceConnectionId: source.id,
          payload: { httpStatus: err.httpStatus, kind: err.kind },
        }).catch(() => {});
      }
      await prisma.processingAttempt.create({
        data: {
          workspaceId: source.workspaceId,
          sourceConnectionId: source.id,
          attemptType: "FETCH",
          result: "ERROR",
          errorCode: String(detectRes.error.httpStatus ?? detectRes.error.kind),
          errorMessage: detectRes.error.message ?? null,
        },
      });
      return;
    }

    normalizedOrders = detectRes.data.orders;
    nextCursor = detectRes.data.nextCursor ?? null;
    if (source.runtimeMode === "LIVE_BROWSER_TOKEN") {
      liveDetectAtBySource.set(source.id, Date.now());
    }
  } else {
    await maybeRetryPendingRemoteConfirms(source, accessToken);
    return;
  }

  let createdCount = 0;
  let updatedCount = 0;

  for (const order of normalizedOrders) {
    const claimedByTake =
      justTakenExternalOrderIds.has(order.externalOrderId) ||
      claimByTakeCandidate(order, justTakenCandidates);

    const existingCaught = await prisma.caughtOrder.findFirst({
      where: {
        sourceConnectionId: source.id,
        incomingOrder: {
          externalOrderId: order.externalOrderId,
        },
      },
      select: { id: true, status: true },
    });

    if (!existingCaught) {
      console.log(
        `[first-seen] source=${source.id} channel=PROCESSING externalOrderId=${order.externalOrderId} takeRequestId=n/a brand=${order.merchantTitle ?? "n/a"} amount=${order.fiatAmount ?? "n/a"} deltaMs=0`,
      );
    }

    const res = await prisma.incomingOrder.upsert({
      where: {
        sourceConnectionId_externalOrderId: {
          sourceConnectionId: source.id,
          externalOrderId: order.externalOrderId,
        },
      },
      update: {
        merchantTitle: order.merchantTitle ?? null,
        fiatAmount: order.fiatAmount,
        fiatCurrency: order.fiatCurrency,
        cryptoAmount: order.cryptoAmount ?? null,
        cryptoCurrency: order.cryptoCurrency ?? null,
        rawPayload: order.raw as any,
        sourceCreatedAt: order.sourceCreatedAt ?? null,
        eventType: order.eventType,
      },
      create: {
        workspaceId: source.workspaceId,
        sourceConnectionId: source.id,
        externalOrderId: order.externalOrderId,
        merchantTitle: order.merchantTitle ?? null,
        fiatAmount: order.fiatAmount,
        fiatCurrency: order.fiatCurrency,
        cryptoAmount: order.cryptoAmount ?? null,
        cryptoCurrency: order.cryptoCurrency ?? null,
        rawPayload: order.raw as any,
        sourceCreatedAt: order.sourceCreatedAt ?? null,
        eventType: order.eventType,
      },
    });

    if (!existingCaught) {
      createdCount++;
    } else {
      updatedCount++;
    }

    const directQrData = qrDataByExternalOrderId.get(order.externalOrderId) ?? null;

    const caught = await prisma.caughtOrder.upsert({
      where: { incomingOrderId: res.id },
      update: {},
      create: {
        workspaceId: source.workspaceId,
        sourceConnectionId: source.id,
        incomingOrderId: res.id,
        amount: res.fiatAmount,
        currency: res.fiatCurrency,
        qrData: directQrData,
        qrStatus: directQrData ? "READY" : "MISSING",
        status: claimedByTake ? "CLAIMED" : "NEW",
        claimedAt: claimedByTake ? new Date() : null,
      },
    });
    if (claimedByTake) {
      await prisma.caughtOrder.updateMany({
        where: {
          id: caught.id,
          status: "NEW",
        },
        data: {
          status: "CLAIMED",
          claimedAt: caught.claimedAt ?? new Date(),
        },
      });
    }
    if (directQrData) {
      await prisma.caughtOrder.update({
        where: { id: caught.id },
        data: {
          qrData: directQrData,
          qrStatus: "READY",
        },
      });
    }
    if (immediateExternalOrderIds.has(order.externalOrderId)) {
      console.log(
        `[live-order] source=${source.id} title="${source.title}" state=DB_SYNC externalOrderId=${order.externalOrderId} incomingOrderId=${res.id} caughtOrderId=${caught.id} status=${claimedByTake ? "CLAIMED" : caught.status} hasQr=${Boolean(directQrData)}`,
      );
    }
    if (existingCaught) {
      publishOrderUpdated(source.workspaceId, caught.id, source.id);
    }
    if (!existingCaught) {
      publishNewOrder(source.workspaceId, caught.id, source.id);
    }
  }

  await prisma.sourceConnection.update({
    where: { id: source.id },
    data: {
      lastCursor: nextCursor ?? source.lastCursor,
      lastSuccessAt: new Date(),
      requiresTokenRefresh: false,
      lastErrorKind: null,
      lastErrorMessage: null,
      lastHttpStatus: null,
    },
  });

  await prisma.processingAttempt.create({
    data: {
      workspaceId: source.workspaceId,
      sourceConnectionId: source.id,
      attemptType: "MATCH",
      result: "SUCCESS",
      errorCode: null,
      errorMessage: null,
      payload: {
        createdCount,
        updatedCount,
        durationMs: Date.now() - detectStart,
      },
    },
  });

  // ФАЗА B: ENRICH (bounded by request budget per tick to stay under RPM target)
  const maxDetailsFetches = Math.max(0, MAX_REQUESTS_PER_TICK_PER_SOURCE - 1); // 1 request already used by detect phase
  const enrichCandidates = normalizedOrders.slice(0, maxDetailsFetches);
  for (const order of enrichCandidates) {
    const incoming = await prisma.incomingOrder.findUnique({
      where: {
        sourceConnectionId_externalOrderId: {
          sourceConnectionId: source.id,
          externalOrderId: order.externalOrderId,
        },
      },
      include: { caughtOrder: true },
    });
    if (!incoming || !incoming.caughtOrder || incoming.caughtOrder.qrStatus === "READY") continue;

    const detailsRes = await fetchOrderDetails({
      accessToken,
      sourceConnectionId: source.id,
      runtimeMode: source.runtimeMode,
      apiBaseUrl: source.apiBaseUrl,
      browserDebugUrl: source.browserDebugUrl,
      timeoutMs: source.requestTimeoutMs,
      minTakeAmountRub: source.minTakeAmountRub,
      maxTakeAmountRub: source.maxTakeAmountRub,
      externalOrderId: order.externalOrderId,
    });

    if (!detailsRes.ok) {
      console.warn(
        `[live-details] source=${source.id} title="${source.title}" state=ERROR externalOrderId=${order.externalOrderId} transport=browser-context kind=${detailsRes.error.kind} status=${detailsRes.error.httpStatus ?? "n/a"} message=${detailsRes.error.message ?? ""}`,
      );
      await prisma.processingAttempt.create({
        data: {
          workspaceId: source.workspaceId,
          sourceConnectionId: source.id,
          incomingOrderId: incoming.id,
          caughtOrderId: incoming.caughtOrder.id,
          attemptType: "ENRICH",
          result: "ERROR",
          errorCode: String(detailsRes.error.httpStatus ?? detailsRes.error.kind),
          errorMessage: detailsRes.error.message ?? null,
        },
      });
      continue;
    }

    const qrData = detailsRes.data.qrData;
    await prisma.caughtOrder.update({
      where: { id: incoming.caughtOrder.id },
      data: {
        qrData,
        qrStatus: qrData ? "READY" : "MISSING",
      },
    });
    publishOrderUpdated(source.workspaceId, incoming.caughtOrder.id, source.id);
    console.log(
      `[live-details] source=${source.id} title="${source.title}" state=SUCCESS externalOrderId=${order.externalOrderId} transport=browser-context hasQr=${Boolean(qrData)} incomingOrderId=${incoming.id} caughtOrderId=${incoming.caughtOrder.id}`,
    );

    await prisma.processingAttempt.create({
      data: {
        workspaceId: source.workspaceId,
        sourceConnectionId: source.id,
        incomingOrderId: incoming.id,
        caughtOrderId: incoming.caughtOrder.id,
        attemptType: "ENRICH",
        result: "SUCCESS",
        payload: {
          hasQr: Boolean(qrData),
        },
      },
    });
  }

  if (normalizedOrders.length > enrichCandidates.length) {
    await prisma.processingAttempt.create({
      data: {
        workspaceId: source.workspaceId,
        sourceConnectionId: source.id,
        attemptType: "ENRICH",
        result: "SUCCESS",
        payload: {
          skippedDueToRateBudget: normalizedOrders.length - enrichCandidates.length,
          maxDetailsFetches,
        },
      },
    });
  }

  await maybeRetryPendingRemoteConfirms(source, accessToken);

  const totalTickMs = Date.now() - detectStart;
  const avgTakeMs = takeTimings.length > 0 ? Math.round(takeTimings.reduce((a, b) => a + b, 0) / takeTimings.length) : 0;
  const maxTakeMs = takeTimings.length > 0 ? Math.max(...takeTimings) : 0;
  console.log(
    `[ingestion-tick] source=${source.id} title="${source.title}" totalMs=${totalTickMs} takeAttempts=${takeTimings.length} avgTakeMs=${avgTakeMs} maxTakeMs=${maxTakeMs} orders=${normalizedOrders.length}`,
  );
}

export const INGESTION_TICK_MS = DEFAULT_INGESTION_TICK_MS;

function shouldRunScheduledLiveDetect(sourceId: string, intervalMs: number) {
  const lastDetectAt = liveDetectAtBySource.get(sourceId) ?? 0;
  return Date.now() - lastDetectAt >= intervalMs;
}

function claimLiveTokenOwnership(params: {
  sourceConnectionId: string;
  accessToken: string;
  baseUrl: string;
}) {
  const now = Date.now();

  for (const [fingerprint, owner] of Array.from(liveTokenOwnerByFingerprint.entries())) {
    if (now - owner.seenAt > LIVE_TOKEN_OWNER_STALE_MS) {
      liveTokenOwnerByFingerprint.delete(fingerprint);
    }
  }

  const fingerprint = createHash("sha256")
    .update(`${params.baseUrl}|${params.accessToken || params.sourceConnectionId}`)
    .digest("hex");
  const owner = liveTokenOwnerByFingerprint.get(fingerprint);

  if (owner && owner.sourceConnectionId !== params.sourceConnectionId) {
    owner.seenAt = now;
    return {
      isOwner: false as const,
      ownerSourceConnectionId: owner.sourceConnectionId,
    };
  }

  liveTokenOwnerByFingerprint.set(fingerprint, {
    sourceConnectionId: params.sourceConnectionId,
    seenAt: now,
  });

  return {
    isOwner: true as const,
    ownerSourceConnectionId: params.sourceConnectionId,
  };
}

function getSourceBaseUrl(source: SourceConnection) {
  const raw = source.apiBaseUrl?.trim() || process.env.CRYPTOBOT_BASE_URL || "https://app.send.tg";
  return new URL(raw).origin;
}

function canProcessSourceOnThisNode(source: SourceConnection) {
  if (source.runtimeMode !== "LIVE_BROWSER_TOKEN") {
    return true;
  }

  if (!CAPTURE_NODE_ID) {
    return true;
  }

  const assignedNode = source.captureNodeId?.trim() || null;
  return assignedNode === CAPTURE_NODE_ID;
}

function canUseAttachedBrowserWithoutToken(source: SourceConnection) {
  return (
    source.runtimeMode === "LIVE_BROWSER_TOKEN" &&
    Boolean(CAPTURE_NODE_ID) &&
    Boolean(source.browserDebugUrl?.trim()) &&
    canProcessSourceOnThisNode(source)
  );
}

function claimByTakeCandidate(order: NormalizedOrder, candidates: PendingTakeCandidate[]) {
  const index = candidates.findIndex((candidate) => matchesTakeCandidate(order, candidate));
  if (index === -1) {
    return false;
  }

  candidates.splice(index, 1);
  return true;
}

function matchesTakeCandidate(order: NormalizedOrder, candidate: PendingTakeCandidate) {
  const raw = order.raw as Record<string, unknown>;
  const orderProvider = typeof raw.provider === "string" ? raw.provider : null;
  const orderBrand = order.merchantTitle ?? null;
  const orderAmount = Number(order.fiatAmount);
  const candidateAmount = candidate.amountFiat == null ? null : Number(candidate.amountFiat);

  if (candidate.provider && orderProvider && normalizeLoose(candidate.provider) !== normalizeLoose(orderProvider)) {
    return false;
  }

  if (candidate.brandName && orderBrand && normalizeLoose(candidate.brandName) !== normalizeLoose(orderBrand)) {
    return false;
  }

  if (candidateAmount != null && Number.isFinite(candidateAmount) && Math.abs(orderAmount - candidateAmount) > 0.01) {
    return false;
  }

  return Boolean(candidate.provider || candidate.brandName || candidate.amountFiat);
}

function normalizeLoose(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

async function sweepStalePendingConfirms(source: SourceConnection) {
  // DISABLED: sweep is too aggressive without browserDebugUrl.
  // Orders may still get confirmed via browser-context HTTP requests.
  // Re-enable when a proper browserDebugUrl is configured.
  return;

  const sessionCheck = checkBrowserSession({
    runtimeMode: source.runtimeMode,
    browserDebugUrl: source.browserDebugUrl,
    captureNodeId: source.captureNodeId,
    confirmMethodId: source.confirmMethodId,
  });

  if (sessionCheck.canProceed) {
    return;
  }

  const staleThreshold = new Date(Date.now() - 300_000);
  const staleOrders = await prisma.caughtOrder.findMany({
    where: {
      workspaceId: source.workspaceId,
      sourceConnectionId: source.id,
      status: "PAID",
      remoteConfirmStatus: "PENDING",
      processedAt: { lt: staleThreshold },
    },
    include: {
      incomingOrder: { select: { id: true, externalOrderId: true } },
    },
  });

  for (const order of staleOrders) {
    const queuedAt = order.processedAt?.getTime() ?? Date.now();
    const queuedDuration = Date.now() - queuedAt;

    await prisma.caughtOrder.update({
      where: { id: order.id },
      data: {
        remoteConfirmStatus: "FAILED",
        remoteConfirmError: `REMOTE_CONFIRM_FAILED_NO_BROWSER_SESSION: ${sessionCheck.blockingReason}`,
      },
    });
    publishOrderUpdated(source.workspaceId, order.id, source.id);
    console.warn(
      `[live-sweep] source=${source.id} state=REMOTE_CONFIRM_FAILED_NO_BROWSER_SESSION externalOrderId=${order.incomingOrder.externalOrderId} reason=${sessionCheck.blockingReason} queuedForMs=${queuedDuration}`,
    );
    await prisma.processingAttempt.create({
      data: {
        workspaceId: source.workspaceId,
        sourceConnectionId: source.id,
        incomingOrderId: order.incomingOrder.id,
        caughtOrderId: order.id,
        attemptType: "REMOTE_CONFIRM",
        result: "ERROR",
        errorCode: "FAILED_NO_BROWSER_SESSION",
        errorMessage: sessionCheck.blockingReason,
        payload: {
          externalOrderId: order.incomingOrder.externalOrderId,
          localStatus: "PAID",
          remoteStatus: null,
          queuedForMs: queuedDuration,
        },
      },
    });
  }

  if (staleOrders.length > 0) {
    console.log(
      `[live-sweep] source=${source.id} swept=${staleOrders.length} stalePendingOrders reason=${sessionCheck.blockingReason}`,
    );
  }
}

async function retryPendingRemoteConfirms(
  source: SourceConnection,
  accessToken: string,
  options?: { includeFreshlyPaid?: boolean },
) {
  await prisma.caughtOrder.updateMany({
    where: {
      workspaceId: source.workspaceId,
      sourceConnectionId: source.id,
      status: "PAID",
      remoteConfirmStatus: "CONFIRMED",
    },
    data: {
      status: "SUCCESS",
      remoteConfirmError: null,
    },
  });

  // Sweep 1: Fail-stale PENDING orders that have no browser session
  await sweepStalePendingConfirms(source);

  // Sweep 2: Retry retryable PENDING orders
  const retryCandidates = await prisma.caughtOrder.findMany({
    where: {
      workspaceId: source.workspaceId,
      sourceConnectionId: source.id,
      status: "PAID",
      ...(options?.includeFreshlyPaid
        ? {}
        : {
            processedAt: { lte: new Date(Date.now() - 3_000) },
            updatedAt: { lte: new Date(Date.now() - 10_000) },
          }),
    },
    include: {
      incomingOrder: { select: { id: true, externalOrderId: true } },
    },
    orderBy: { processedAt: "asc" },
    take: 2,
  });

  for (const order of retryCandidates) {
    if (!order.incomingOrder?.externalOrderId || !shouldRetryRemoteConfirm(order)) {
      continue;
    }

    // Precheck: if browser session is not available, fail immediately
    const sessionCheck = checkBrowserSession({
      runtimeMode: source.runtimeMode,
      browserDebugUrl: source.browserDebugUrl,
      captureNodeId: source.captureNodeId,
      confirmMethodId: source.confirmMethodId,
    });

    if (!sessionCheck.canProceed) {
      const queuedAt = order.processedAt?.getTime() ?? Date.now();
      const queuedDuration = Date.now() - queuedAt;

      // If been pending for more than 2 minutes, mark as FAILED
      if (queuedDuration > 120_000) {
        await prisma.caughtOrder.update({
          where: { id: order.id },
          data: {
            remoteConfirmStatus: "FAILED",
            remoteConfirmError: `REMOTE_CONFIRM_FAILED_NO_BROWSER_SESSION: ${sessionCheck.blockingReason}`,
          },
        });
        publishOrderUpdated(source.workspaceId, order.id, source.id);
        console.warn(
          `[live-complete] source=${source.id} state=REMOTE_CONFIRM_FAILED_NO_BROWSER_SESSION externalOrderId=${order.incomingOrder.externalOrderId} reason=${sessionCheck.blockingReason} queuedForMs=${queuedDuration}`,
        );
        await prisma.processingAttempt.create({
          data: {
            workspaceId: source.workspaceId,
            sourceConnectionId: source.id,
            incomingOrderId: order.incomingOrder.id,
            caughtOrderId: order.id,
            attemptType: "REMOTE_CONFIRM",
            result: "ERROR",
            errorCode: "FAILED_NO_BROWSER_SESSION",
            errorMessage: sessionCheck.blockingReason,
            payload: {
              externalOrderId: order.incomingOrder.externalOrderId,
              localStatus: "PAID",
              remoteStatus: null,
              queuedForMs: queuedDuration,
            },
          },
        });
        continue;
      }

      // Still within grace period — skip retry but keep PENDING
      console.log(
        `[live-complete] source=${source.id} state=REMOTE_CONFIRM_SKIPPED_NO_BROWSER externalOrderId=${order.incomingOrder.externalOrderId} reason=${sessionCheck.blockingReason} queuedForMs=${queuedDuration}`,
      );
      continue;
    }

    const remoteConfirmUpdate = await resolveRemoteConfirmUpdate({
      accessToken,
      sourceConnectionId: source.id,
      runtimeMode: source.runtimeMode,
      apiBaseUrl: source.apiBaseUrl,
      browserDebugUrl: source.browserDebugUrl,
      captureNodeId: source.captureNodeId,
      timeoutMs: source.requestTimeoutMs,
      confirmMethodId: source.confirmMethodId,
      externalOrderId: order.incomingOrder.externalOrderId,
      queuedAt: order.processedAt?.getTime(),
    });

    await prisma.caughtOrder.update({
      where: { id: order.id },
      data: {
        status: remoteConfirmUpdate.localStatus,
        remoteConfirmStatus: remoteConfirmUpdate.remoteConfirmStatus,
        remoteConfirmError: remoteConfirmUpdate.remoteConfirmError,
      },
    });
    publishOrderUpdated(source.workspaceId, order.id, source.id);
    console.log(
      `[live-complete] source=${source.id} title="${source.title}" state=${remoteConfirmUpdate.remoteConfirmStatus} externalOrderId=${order.incomingOrder.externalOrderId} localStatus=${remoteConfirmUpdate.localStatus} remoteStatus=${remoteConfirmUpdate.remoteStatus ?? "n/a"}`,
    );

    await prisma.processingAttempt.create({
      data: {
        workspaceId: source.workspaceId,
        sourceConnectionId: source.id,
        incomingOrderId: order.incomingOrder.id,
        caughtOrderId: order.id,
        attemptType: "REMOTE_CONFIRM",
        result: remoteConfirmUpdate.remoteConfirmStatus === "CONFIRMED" ? "SUCCESS" : "PENDING",
        errorCode: remoteConfirmUpdate.remoteConfirmStatus === "CONFIRMED" ? null : remoteConfirmUpdate.remoteConfirmStatus,
        errorMessage: remoteConfirmUpdate.remoteConfirmError,
        payload: {
          externalOrderId: order.incomingOrder.externalOrderId,
          localStatus: remoteConfirmUpdate.localStatus,
          remoteStatus: remoteConfirmUpdate.remoteStatus,
        },
      },
    });
  }
}

async function maybeRetryPendingRemoteConfirms(
  source: SourceConnection,
  accessToken: string,
  options?: { force?: boolean },
) {
  const requestedImmediateRemoteConfirm = consumeImmediateRemoteConfirm(source.id);
  const now = Date.now();
  const lastSweepAt = remoteConfirmSweepAtBySource.get(source.id) ?? 0;
  if (!options?.force && !requestedImmediateRemoteConfirm && now - lastSweepAt < REMOTE_CONFIRM_SWEEP_INTERVAL_MS) {
    return;
  }

  remoteConfirmSweepAtBySource.set(source.id, now);
  try {
    await retryPendingRemoteConfirms(source, accessToken, {
      includeFreshlyPaid: requestedImmediateRemoteConfirm,
    });
  } catch (error) {
    remoteConfirmSweepAtBySource.delete(source.id);
    throw error;
  }
}

type PersistClaimedPlaceholderOrderParams = {
  source: SourceConnection;
  externalOrderId: string;
  candidate?: PendingTakeCandidate | null;
  observedManualTake?: boolean;
};

type PersistClaimedPlaceholderOrderResult = {
  incomingOrderId: string;
  caughtOrderId: string;
  amount: number;
  currency: string;
  dbAction: "created" | "claimed-existing" | "reused-existing";
  uiEvent: "new_order" | "order_updated" | "none";
};

async function persistClaimedPlaceholderOrder(
  params: PersistClaimedPlaceholderOrderParams,
): Promise<PersistClaimedPlaceholderOrderResult> {
  const now = new Date();
  const placeholderAmount = parseCandidateAmount(params.candidate?.amountFiat) ?? 0;
  const placeholderCurrency = "RUB";
  const placeholderMerchantTitle = params.candidate?.brandName?.trim() || null;

  const incoming = await prisma.incomingOrder.findUnique({
    where: {
      sourceConnectionId_externalOrderId: {
        sourceConnectionId: params.source.id,
        externalOrderId: params.externalOrderId,
      },
    },
    select: {
      id: true,
      fiatAmount: true,
      fiatCurrency: true,
    },
  });

  const incomingOrderId =
    incoming?.id ??
    (
      await prisma.incomingOrder.create({
        data: {
          workspaceId: params.source.workspaceId,
          sourceConnectionId: params.source.id,
          externalOrderId: params.externalOrderId,
          merchantTitle: placeholderMerchantTitle,
          fiatAmount: placeholderAmount,
          fiatCurrency: placeholderCurrency,
          rawPayload: {
            placeholder: true,
            pendingDetails: true,
            observedManualTake: Boolean(params.observedManualTake),
            takeRequestId: params.candidate?.takeRequestId ?? null,
            candidate: params.candidate
              ? {
                  provider: params.candidate.provider ?? null,
                  brandName: params.candidate.brandName ?? null,
                  amountFiat: params.candidate.amountFiat ?? null,
                  url: params.candidate.url ?? null,
                }
              : null,
          } as any,
          sourceCreatedAt: now,
          eventType: "NEW_ORDER",
        },
        select: { id: true },
      })
    ).id;

  const caught = await prisma.caughtOrder.findUnique({
    where: { incomingOrderId: incomingOrderId },
    select: {
      id: true,
      status: true,
      claimedAt: true,
    },
  });

  const amount = incoming ? Number(incoming.fiatAmount) : placeholderAmount;
  const currency = incoming?.fiatCurrency ?? placeholderCurrency;

  if (!caught) {
    const createdCaught = await prisma.caughtOrder.create({
      data: {
        workspaceId: params.source.workspaceId,
        sourceConnectionId: params.source.id,
        incomingOrderId,
        amount,
        currency,
        qrData: null,
        qrStatus: "MISSING",
        status: "CLAIMED",
        claimedAt: now,
      },
      select: { id: true },
    });
    const realtimeStart = Date.now();
    console.log(
      `[live-capture] source=${params.source.id} phase=REALTIME_PUSH_START externalOrderId=${params.externalOrderId} caughtOrderId=${createdCaught.id} takeRequestId=${params.candidate?.takeRequestId ?? "n/a"}`,
    );
    publishNewOrder(params.source.workspaceId, createdCaught.id, params.source.id);
    console.log(
      `[live-capture] source=${params.source.id} phase=REALTIME_PUSH_OK externalOrderId=${params.externalOrderId} caughtOrderId=${createdCaught.id} publishMs=${Date.now() - realtimeStart}`,
    );
    return {
      incomingOrderId,
      caughtOrderId: createdCaught.id,
      amount,
      currency,
      dbAction: "created",
      uiEvent: "new_order",
    };
  }

  if (caught.status === "NEW" || !caught.claimedAt) {
    await prisma.caughtOrder.update({
      where: { id: caught.id },
      data: {
        ...(caught.status === "NEW" ? { status: "CLAIMED" } : {}),
        claimedAt: caught.claimedAt ?? now,
      },
    });
    const realtimeStart = Date.now();
    console.log(
      `[live-capture] source=${params.source.id} phase=REALTIME_PUSH_START externalOrderId=${params.externalOrderId} caughtOrderId=${caught.id} takeRequestId=${params.candidate?.takeRequestId ?? "n/a"}`,
    );
    publishOrderUpdated(params.source.workspaceId, caught.id, params.source.id);
    console.log(
      `[live-capture] source=${params.source.id} phase=REALTIME_PUSH_OK externalOrderId=${params.externalOrderId} caughtOrderId=${caught.id} publishMs=${Date.now() - realtimeStart}`,
    );
    return {
      incomingOrderId,
      caughtOrderId: caught.id,
      amount,
      currency,
      dbAction: "claimed-existing",
      uiEvent: "order_updated",
    };
  }

  return {
    incomingOrderId,
    caughtOrderId: caught.id,
    amount,
    currency,
    dbAction: "reused-existing",
    uiEvent: "none",
  };
}

function parseCandidateAmount(amountFiat: string | null | undefined) {
  if (!amountFiat) return null;
  const normalized = amountFiat.replace(/\s+/g, "").replace(",", ".");
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) {
    return null;
  }
  return parsed;
}

