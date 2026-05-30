import type { Browser, BrowserContext, CDPSession, Locator, Page } from "playwright";
import type { WebSocket as NodeWebSocket } from "ws";
import type { CryptoBotConnectionConfig, CryptoBotErrorInfo } from "./types";
import { signalIngestionWake } from "@/services/ingestion-signals";

const LIVE_QUEUE_PATH = "/p2c/orders";
const DEFAULT_HEADLESS = process.env.PLAYWRIGHT_HEADLESS !== "false";
const DEFAULT_SKIP_TAKE_WINDOW_MS = 100;
const DEFAULT_COOLDOWN_BACKOFF_MS = 60_000;
const DEFAULT_CANDIDATE_WAIT_MS = 75;
const INITIAL_QUEUE_WARMUP_MS = 1_500;
const ATTACHED_BROWSER_QUEUE_WARMUP_MS = 500;
const HEADLESS_DOM_QUEUE_REFRESH_INTERVAL_MS = 2_000;
const HEADLESS_DOM_QUEUE_RENDER_WAIT_MS = 350;
const DIRECT_QUEUE_CONNECT_TIMEOUT_MS = 5_000;
const AUTO_REFRESH_INTERVAL_MS = 10_000;
const ENABLE_DIRECT_QUEUE_SOCKET = true;
const ENABLE_BROWSER_QUEUE_FILTERS = false;
const ENABLE_DOM_CLICK_FALLBACK = process.env.ENABLE_DOM_CLICK_FALLBACK === "true";
const SOCKET_PATH_SEGMENT = "/internal/v1/p2c-socket/";
const SOCKET_EVENT_PREFIX = "42";
const SOCKET_CONNECTED_PREFIX = "40";
const SOCKET_LIST_INITIALIZE_FRAME = '42["list:initialize"]';
const RATE_LIMIT_BACKOFF_MS = 10000;
const MAX_TAKE_ATTEMPTS_PER_ORDER = 1;
const TAKE_THROTTLE_MS = 2000;
const ENABLE_DIRECT_HTTP_TAKE = false;
const SOCKET_BENCH_LOG = process.env.SOCKET_BENCH_LOG === "true";

let socketBenchConnectStart = 0;
let socketBenchLastEvent = 0;
let socketBenchSnapshot = 0;

type BrowserTakeState = "NO_ORDER" | "COOLDOWN" | "TAKEN" | "MISSED";

export type BrowserTakeMetrics = {
  candidateWaitMs: number;
  queueDepthBeforeTake: number;
  queuedAgeMs: number | null;
  requestDurationMs: number | null;
  totalTakeLatencyMs: number | null;
  throttleSkipMs: number | null;
};

export type PendingTakeCandidate = {
  takeRequestId: string;
  provider?: string | null;
  brandName?: string | null;
  amountFiat?: string | null;
  payload?: string | null;
  url?: string | null;
  queuedAt: number;
};

type BrowserTakeResult =
  | {
      ok: true;
      state: BrowserTakeState;
      metrics: BrowserTakeMetrics;
      externalOrderId?: string;
      takeRequestId?: string;
      cooldownUntil?: Date;
      candidate?: PendingTakeCandidate;
    }
  | { ok: false; error: CryptoBotErrorInfo };

type LiveBrowserSessionRestartConfig = {
  accessToken: string;
  baseUrl: string;
  browserDebugUrl: string | null;
  timeoutMs: number;
  minTakeAmountRub: number | null;
  maxTakeAmountRub: number | null;
};

type LiveBrowserSession = {
  sourceConnectionId: string;
  browser: Browser;
  context: BrowserContext;
  page: Page;
  ownsBrowser: boolean;
  ownsPage: boolean;
  accessToken: string;
  baseUrl: string;
  browserDebugUrl: string | null;
  restartConfig: LiveBrowserSessionRestartConfig | null;
  timeoutMs: number;
  minTakeAmountRub: number | null;
  maxTakeAmountRub: number | null;
  lastTakeAttemptAt: number;
  queueWarmupUntil: number;
  lastQueueEventAt: number;
  queue: PendingTakeCandidate[];
  knownTakeIds: Set<string>;
  failedTakeIds: Map<string, number>;
  socketAttached: boolean;
  cdpSession: CDPSession | null;
  trackedSocketRequestIds: Set<string>;
  directQueueSocket: NodeWebSocket | null;
  directQueueConnectPromise: Promise<void> | null;
  candidateWaiters: Set<() => void>;
  filtersSignature: string | null;
  pageTakeTrackerAttached: boolean;
  observedManualTakeOrderIds: string[];
  observedManualTakeSeen: Set<string>;
  pendingBrowserRequests: Set<Promise<unknown>>;
  lastDomQueueRefreshAt: number;
  autoRefreshTimer: NodeJS.Timer | null;
};

const sessions = new Map<string, LiveBrowserSession>();

function toRestartConfig(config: LiveBrowserSessionRestartConfig): LiveBrowserSessionRestartConfig {
  return {
    accessToken: config.accessToken,
    baseUrl: config.baseUrl,
    browserDebugUrl: config.browserDebugUrl,
    timeoutMs: config.timeoutMs,
    minTakeAmountRub: config.minTakeAmountRub,
    maxTakeAmountRub: config.maxTakeAmountRub,
  };
}

export function normalizeAccessTokenValue(accessToken: string) {
  const trimmed = accessToken.trim();
  if (!trimmed) return "";

  const cookieMatch = trimmed.match(/(?:^|;\s*)access_token=([^;]+)/i);
  const rawValue = (cookieMatch?.[1] ?? trimmed).trim();
  if (!rawValue) return "";

  return /%[0-9A-Fa-f]{2}/.test(rawValue) ? rawValue : encodeURIComponent(rawValue);
}

export function formatLiveCandidateLog(params: {
  sourceConnectionId: string;
  state: "CANDIDATES" | "SAFE_CANDIDATES";
  candidates: PendingTakeCandidate[];
}) {
  if (params.candidates.length === 0) {
    return null;
  }

  return `[live-dom] source=${params.sourceConnectionId} state=${params.state} count=${params.candidates.length} firstTakeRequestId=${params.candidates[0]?.takeRequestId ?? "n/a"} firstAmount=${params.candidates[0]?.amountFiat ?? "n/a"}`;
}

export function filterAndDedupePendingTakeCandidates(
  candidates: Array<PendingTakeCandidate | null | undefined>,
  options?: {
    minTakeAmountRub?: number | null;
    maxTakeAmountRub?: number | null;
  },
) {
  const unique = new Map<string, PendingTakeCandidate>();
  for (const candidate of candidates) {
    if (!candidate?.takeRequestId) continue;
    if (unique.has(candidate.takeRequestId)) continue;
    if (!passesAmountBounds(candidate, options?.minTakeAmountRub ?? null, options?.maxTakeAmountRub ?? null)) {
      continue;
    }
    unique.set(candidate.takeRequestId, candidate);
  }

  return Array.from(unique.values());
}

export async function attemptLiveBrowserTake(params: {
  sourceConnectionId: string;
  connection: CryptoBotConnectionConfig;
}): Promise<BrowserTakeResult> {
  const sessionConfig = getLiveBrowserSessionConfig(params.connection);

  return attemptLiveBrowserTakeWithRecovery({
    sourceConnectionId: params.sourceConnectionId,
    sessionConfig,
    allowClosedSessionRetry: true,
  });
}

function logTakeTimings(sourceConnectionId: string, timings: Record<string, number>, result: string) {
  const parts = Object.entries(timings)
    .filter(([_, v]) => typeof v === "number")
    .map(([k, v]) => `${k}=${v}ms`);
  console.log(
    `[live-timing] source=${sourceConnectionId} result=${result} ${parts.join(" ")}`,
  );
}

async function attemptLiveBrowserTakeWithRecovery(params: {
  sourceConnectionId: string;
  sessionConfig: ReturnType<typeof getLiveBrowserSessionConfig>;
  allowClosedSessionRetry: boolean;
}): Promise<BrowserTakeResult> {
  const { sourceConnectionId, sessionConfig } = params;
  const takeStart = Date.now();
  const timings: Record<string, number> = {};

  console.log(
    `[live-take] source=${sourceConnectionId} phase=ATTEMPT_START allowClosedSessionRetry=${params.allowClosedSessionRetry}`,
  );

  const sessionStart = Date.now();
  const session = await getOrCreateSession(sourceConnectionId, sessionConfig);
  timings.getSessionMs = Date.now() - sessionStart;

  try {
  const now = Date.now();
  const sinceLastAttemptMs = now - session.lastTakeAttemptAt;
  if (sinceLastAttemptMs < DEFAULT_SKIP_TAKE_WINDOW_MS && session.queue.length === 0) {
    return {
      ok: true,
      state: "MISSED",
      metrics: {
        candidateWaitMs: 0,
        queueDepthBeforeTake: session.queue.length,
        queuedAgeMs: null,
        requestDurationMs: null,
        totalTakeLatencyMs: null,
        throttleSkipMs: DEFAULT_SKIP_TAKE_WINDOW_MS - sinceLastAttemptMs,
      },
    };
  }

  const pageStart = Date.now();
  await ensureQueuePage(session, { forceReload: false });
  timings.ensurePageMs = Date.now() - pageStart;

  console.log(
    `[live-take] source=${sourceConnectionId} phase=QUEUE_PAGE_READY pageUrl=${session.page.url()} queueDepth=${session.queue.length} warmupUntil=${session.queueWarmupUntil}`,
  );

  const cooldownStart = Date.now();
  if (await isCooldownVisible(session.page)) {
    timings.checkCooldownMs = Date.now() - cooldownStart;
    logTakeTimings(sourceConnectionId, { ...timings, totalMs: Date.now() - takeStart }, "COOLDOWN");
    return {
      ok: true,
      state: "COOLDOWN",
      metrics: {
        candidateWaitMs: 0,
        queueDepthBeforeTake: session.queue.length,
        queuedAgeMs: null,
        requestDurationMs: null,
        totalTakeLatencyMs: null,
        throttleSkipMs: null,
      },
      cooldownUntil: new Date(Date.now() + DEFAULT_COOLDOWN_BACKOFF_MS),
    };
  }
  timings.checkCooldownMs = Date.now() - cooldownStart;

  const candidateWaitStartedAt = Date.now();
  let candidate: PendingTakeCandidate | null = null;

  console.log(
    `[live-take] source=${sourceConnectionId} phase=WAITING_FOR_CANDIDATE queueDepth=${session.queue.length}`,
  );

  try {
    candidate = await getNextTakeCandidate(session);
  } catch (error) {
    timings.waitCandidateMs = Date.now() - candidateWaitStartedAt;
    console.warn(
      `[live-take] source=${sourceConnectionId} phase=CANDIDATE_WAIT_ERROR message=${error instanceof Error ? error.message : "Unknown"}`,
    );
    const fallbackWaitMs = Date.now() - candidateWaitStartedAt;
    const domTakeResult = await safeAttemptDomTakeFromQueue(session, { candidateWaitMs: fallbackWaitMs });
    if (domTakeResult) {
      return domTakeResult;
    }
    throw error;
  }
  timings.waitCandidateMs = Date.now() - candidateWaitStartedAt;
  const candidateWaitMs = timings.waitCandidateMs;

  console.log(
    `[live-take] source=${sourceConnectionId} phase=CANDIDATE_RESULT hasCandidate=${candidate !== null} waitMs=${candidateWaitMs}`,
  );

  if (!candidate) {
    timings.waitCandidateMs = Date.now() - candidateWaitStartedAt;
    const domTakeResult = await safeAttemptDomTakeFromQueue(session, { candidateWaitMs });
    if (domTakeResult) {
      return domTakeResult;
    }

    logTakeTimings(sourceConnectionId, { ...timings, totalMs: Date.now() - takeStart }, "NO_ORDER");
    return {
      ok: true,
      state: "NO_ORDER",
      metrics: {
        candidateWaitMs,
        queueDepthBeforeTake: 0,
        queuedAgeMs: null,
        requestDurationMs: null,
        totalTakeLatencyMs: null,
        throttleSkipMs: null,
      },
    };
  }

  const queueDepthBeforeTake = session.queue.length + 1;
  const requestStartedAt = Date.now();
  session.lastTakeAttemptAt = requestStartedAt;

  const failedCount = session.failedTakeIds.get(candidate.takeRequestId) ?? 0;
  if (failedCount >= MAX_TAKE_ATTEMPTS_PER_ORDER) {
    console.log(`[live-take] source=${sourceConnectionId} phase=SKIP_MAX_ATTEMPTS takeRequestId=${candidate.takeRequestId} failedCount=${failedCount}`);
    session.queue.shift();
    session.knownTakeIds.add(candidate.takeRequestId);
    return {
      ok: true,
      state: "NO_ORDER",
      metrics: {
        candidateWaitMs,
        queueDepthBeforeTake: 0,
        queuedAgeMs: null,
        requestDurationMs: null,
        totalTakeLatencyMs: null,
        throttleSkipMs: null,
      },
    };
  }

  const timeSinceLastFailed = requestStartedAt - (session.failedTakeIds.get(candidate.takeRequestId + '_time') ?? 0);
  if (failedCount > 0 && timeSinceLastFailed < TAKE_THROTTLE_MS) {
    console.log(`[live-take] source=${sourceConnectionId} phase=SKIP_THROTTLE takeRequestId=${candidate.takeRequestId} failedCount=${failedCount} waitMs=${TAKE_THROTTLE_MS - timeSinceLastFailed}`);
    session.queue.shift();
    return {
      ok: true,
      state: "NO_ORDER",
      metrics: {
        candidateWaitMs,
        queueDepthBeforeTake: 0,
        queuedAgeMs: null,
        requestDurationMs: null,
        totalTakeLatencyMs: null,
        throttleSkipMs: null,
      },
    };
  }

  if (session.browserDebugUrl) {
    session.accessToken = await refreshSessionAccessToken(session, { force: true }).catch(() => session.accessToken);
  }

  console.log(
    `[live-capture] source=${sourceConnectionId} phase=TAKE_POST_START takeRequestId=${candidate.takeRequestId} sinceQueuedMs=${requestStartedAt - candidate.queuedAt} candidateWaitMs=${candidateWaitMs} queueDepth=${queueDepthBeforeTake}`,
  );

  let response: { ok: boolean; data?: Record<string, unknown>; error?: CryptoBotErrorInfo };
  const useDirectHttp = ENABLE_DIRECT_HTTP_TAKE && session.accessToken;

  if (useDirectHttp) {
    if (session.browserDebugUrl) {
      session.accessToken = await refreshSessionAccessToken(session, { force: true }).catch(() => session.accessToken);
    }
    console.log(`[live-capture] source=${sourceConnectionId} phase=DIRECT_HTTP_TAKE takeRequestId=${candidate.takeRequestId}`);
    response = await makeDirectHttpTake(session, candidate.takeRequestId);
  } else {
    response = await requestJsonFromPage<Record<string, unknown>>(session.page, {
      path: `/internal/v1/p2c/payments/take/${encodeURIComponent(candidate.takeRequestId)}`,
      method: "POST",
      refererPath: LIVE_QUEUE_PATH,
    }, session);
    if (response.ok) {
      response = { ok: true, data: response.data };
    } else {
      response = { ok: false, error: response.error };
    }
  }

  const requestFinishedAt = Date.now();
  timings.takeRequestMs = requestFinishedAt - requestStartedAt;
  const metrics: BrowserTakeMetrics = {
    candidateWaitMs,
    queueDepthBeforeTake,
    queuedAgeMs: Math.max(0, requestStartedAt - candidate.queuedAt),
    requestDurationMs: requestFinishedAt - requestStartedAt,
    totalTakeLatencyMs: Math.max(0, requestFinishedAt - candidate.queuedAt),
    throttleSkipMs: null,
  };

  if (!response.ok) {
    const takeError: CryptoBotErrorInfo = response.error ?? {
      kind: "UNKNOWN",
      message: "Live take request failed without error payload",
    };

    if (takeError.httpStatus === 400 || takeError.httpStatus === 409) {
      session.queue.shift();
      session.knownTakeIds.add(candidate.takeRequestId);
      return {
        ok: true,
        state: "MISSED",
        metrics,
        takeRequestId: candidate.takeRequestId,
        candidate,
      };
    }

    if (takeError.kind === "CONTEXT_DESTROYED") {
      console.warn(
        `[live-session] source=${sourceConnectionId} phase=CONTEXT_DESTROYED_DETECTED takeRequestId=${candidate.takeRequestId} message=${takeError.message ?? "Unknown"}`,
      );

      await recoverFromContextDestroyed(sourceConnectionId, sessionConfig, {
        candidateWaitMs,
        queueDepthBeforeTake,
      });

      return {
        ok: true,
        state: "MISSED",
        metrics: {
          candidateWaitMs,
          queueDepthBeforeTake,
          queuedAgeMs: Math.max(0, requestStartedAt - candidate.queuedAt),
          requestDurationMs: requestFinishedAt - requestStartedAt,
          totalTakeLatencyMs: Math.max(0, requestFinishedAt - candidate.queuedAt),
          throttleSkipMs: null,
        },
        takeRequestId: candidate.takeRequestId,
        candidate,
      };
    }

    if (shouldRetryLiveBrowserError(takeError)) {
      const retriedTake = await retryTakeCandidateWithFreshSession(
        sourceConnectionId,
        sessionConfig,
        candidate,
        {
          candidateWaitMs,
          queueDepthBeforeTake,
        },
      );
      if (retriedTake) {
        return retriedTake;
      }
    }

    if (takeError.kind === "NETWORK_ERROR") {
      const domTakeResult = await safeAttemptDomTakeFromQueue(session, { candidateWaitMs });
      if (domTakeResult) {
        return domTakeResult;
      }
    }

    if (takeError.kind === "HTTP_ERROR" && takeError.httpStatus === 401) {
      console.log(`[live-capture] source=${sourceConnectionId} phase=DIRECT_HTTP_401_FALLBACK takeRequestId=${candidate.takeRequestId}`);
      
      const domTakeResult = await safeAttemptDomTakeFromQueue(session, { candidateWaitMs });
      if (domTakeResult) {
        return domTakeResult;
      }
    }

    timings.totalMs = Date.now() - takeStart;
    logTakeTimings(sourceConnectionId, timings, "TAKE_ERROR");
    return { ok: false, error: takeError };
  }

  const takenExternalId = resolveTakenExternalOrderId(response.data, candidate) ?? undefined;
  timings.totalMs = Date.now() - takeStart;
  logTakeTimings(sourceConnectionId, timings, "TAKEN");
  console.log(
    `[live-capture] source=${sourceConnectionId} phase=TAKEN_RESPONSE takeRequestId=${candidate.takeRequestId} externalOrderId=${takenExternalId ?? "n/a"} sinceQueuedMs=${requestFinishedAt - candidate.queuedAt} postMs=${metrics.requestDurationMs ?? "n/a"}`,
  );

  return {
    ok: true,
    state: "TAKEN",
    metrics,
    externalOrderId: takenExternalId,
    takeRequestId: candidate.takeRequestId,
    candidate,
  };
  } catch (error) {
    await closeLiveBrowserSession(sourceConnectionId).catch(() => {});
    if (params.allowClosedSessionRetry && isClosedSessionLikeError(error)) {
      return attemptLiveBrowserTakeWithRecovery({
        sourceConnectionId,
        sessionConfig,
        allowClosedSessionRetry: false,
      });
    }
    return {
      ok: false,
      error: {
        kind: "NETWORK_ERROR",
        message: error instanceof Error ? error.message : "Live browser take failed",
      },
    };
  }
}

export async function requestLiveBrowserJson<T>(params: {
  sourceConnectionId: string;
  connection: CryptoBotConnectionConfig;
  path: string;
  method?: "GET" | "POST";
  body?: unknown;
  refererPath?: string;
}): Promise<{ ok: true; data: T } | { ok: false; error: CryptoBotErrorInfo }> {
  const sessionConfig = getLiveBrowserSessionConfig(params.connection);
  try {
    const session = await getOrCreateSession(params.sourceConnectionId, sessionConfig);

    let result = await requestJsonFromPage<T>(session.page, {
      path: params.path,
      method: params.method,
      body: params.body,
      refererPath: params.refererPath,
    }, session);
    if (!result.ok && shouldRetryLiveBrowserError(result.error)) {
      await closeLiveBrowserSession(params.sourceConnectionId).catch(() => {});
      const freshSession = await getOrCreateSession(params.sourceConnectionId, sessionConfig);
      result = await requestJsonFromPage<T>(
        freshSession.page,
        {
          path: params.path,
          method: params.method,
          body: params.body,
          refererPath: params.refererPath,
        },
        freshSession,
      );
    }
    if (!result.ok && result.error.kind === "CONTEXT_DESTROYED") {
      await closeLiveBrowserSession(params.sourceConnectionId).catch(() => {});
      const freshSession = await getOrCreateSession(params.sourceConnectionId, sessionConfig);
      result = await requestJsonFromPage<T>(
        freshSession.page,
        {
          path: params.path,
          method: params.method,
          body: params.body,
          refererPath: params.refererPath,
        },
        freshSession,
      );
    }
    return result;
  } catch (error) {
    if (isClosedSessionLikeError(error)) {
      await closeLiveBrowserSession(params.sourceConnectionId).catch(() => {});
      try {
        const freshSession = await getOrCreateSession(params.sourceConnectionId, sessionConfig);
        return await requestJsonFromPage<T>(
          freshSession.page,
          {
            path: params.path,
            method: params.method,
            body: params.body,
            refererPath: params.refererPath,
          },
          freshSession,
        );
      } catch (retryError) {
        return {
          ok: false,
          error: {
            kind: "NETWORK_ERROR",
            message: retryError instanceof Error ? retryError.message : "Live browser fetch failed",
          },
        };
      }
    }
    return {
      ok: false,
      error: {
        kind: "NETWORK_ERROR",
        message: error instanceof Error ? error.message : "Live browser fetch failed",
      },
    };
  }
}

export async function closeLiveBrowserSession(sourceConnectionId: string) {
  const session = sessions.get(sourceConnectionId);
  if (!session) return;
  sessions.delete(sourceConnectionId);
  await cleanupLiveBrowserSessionResources(sourceConnectionId, session);
}

async function cleanupLiveBrowserSessionResources(
  sourceConnectionId: string,
  session: LiveBrowserSession,
) {
  session.trackedSocketRequestIds.clear();
  const pendingRequests = Array.from(session.pendingBrowserRequests);
  if (pendingRequests.length > 0) {
    console.warn(
      `[live-session] source=${sourceConnectionId} state=WAIT_PENDING_REQUESTS count=${pendingRequests.length}`,
    );
    await Promise.allSettled(pendingRequests);
  }
  try {
    session.directQueueSocket?.close();
  } catch (error) {
    console.warn(
      `[live-session] source=${sourceConnectionId} state=SOCKET_CLOSE_ERROR message=${error instanceof Error ? error.message : "Unknown socket close error"}`,
    );
  }
  await session.cdpSession?.detach().catch((error) => {
    console.warn(
      `[live-session] source=${sourceConnectionId} state=CDP_DETACH_ERROR message=${error instanceof Error ? error.message : "Unknown CDP detach error"}`,
    );
  });
  session.cdpSession = null;
  session.directQueueSocket = null;
  session.directQueueConnectPromise = null;
  if (session.ownsPage) {
    await session.page.close().catch((error) => {
      console.warn(
        `[live-session] source=${sourceConnectionId} state=PAGE_CLOSE_ERROR message=${error instanceof Error ? error.message : "Unknown page close error"}`,
      );
    });
  }
  if (session.ownsBrowser) {
    await session.context.close().catch((error) => {
      console.warn(
        `[live-session] source=${sourceConnectionId} state=CONTEXT_CLOSE_ERROR message=${error instanceof Error ? error.message : "Unknown context close error"}`,
      );
    });
    await session.browser.close().catch((error) => {
      console.warn(
        `[live-session] source=${sourceConnectionId} state=BROWSER_CLOSE_ERROR message=${error instanceof Error ? error.message : "Unknown browser close error"}`,
      );
    });
  }
}

export function consumeObservedManualTakeOrderIds(sourceConnectionId: string) {
  const session = sessions.get(sourceConnectionId);
  if (!session || session.observedManualTakeOrderIds.length === 0) {
    return [];
  }

  const values = [...session.observedManualTakeOrderIds];
  session.observedManualTakeOrderIds = [];
  session.observedManualTakeSeen.clear();
  return values;
}

async function getOrCreateSession(
  sourceConnectionId: string,
  config: {
    accessToken: string;
    baseUrl: string;
    browserDebugUrl: string | null;
    timeoutMs: number;
    minTakeAmountRub: number | null;
    maxTakeAmountRub: number | null;
  },
) {
  const normalizedAccessToken = normalizeAccessTokenValue(config.accessToken);
  const queueUrl = `${config.baseUrl}${LIVE_QUEUE_PATH}`;
  const existing = sessions.get(sourceConnectionId);
  if (
    existing &&
    canReuseLiveBrowserSession(existing) &&
    existing.accessToken === normalizedAccessToken &&
    existing.baseUrl === config.baseUrl &&
    existing.browserDebugUrl === config.browserDebugUrl
  ) {
    const pageUrl = existing.page.url();
    const needsForceReload = !pageUrl.startsWith(queueUrl);

    console.log(
      `[live-session] source=${sourceConnectionId} phase=SESSION_REUSE reusedExistingPage=true pageUrl=${pageUrl} needsForceReload=${needsForceReload} ownsBrowser=${existing.ownsBrowser} ownsPage=${existing.ownsPage}`,
    );

    existing.accessToken = normalizedAccessToken;
    existing.restartConfig = toRestartConfig(config);
    existing.timeoutMs = config.timeoutMs;
    existing.minTakeAmountRub = config.minTakeAmountRub;
    existing.maxTakeAmountRub = config.maxTakeAmountRub;
    existing.page.setDefaultTimeout(config.timeoutMs);
    await attachSocketTracker(existing);
    if (ENABLE_DIRECT_QUEUE_SOCKET) {
      await ensureDirectQueueSocket(existing);
    }

    let contextAlive = false;
    try {
      await existing.page.evaluate(() => document.readyState);
      contextAlive = true;
    } catch {
      contextAlive = false;
    }

    if (!contextAlive) {
      console.warn(
        `[live-session] source=${sourceConnectionId} phase=CONTEXT_DEAD_DETECTED pageUrl=${pageUrl} forcingReload=true`,
      );
      await ensureQueuePage(existing, { forceReload: true });
    } else {
      await ensureQueuePage(existing, { forceReload: false });
    }

    await ensureQueueFilters(existing);
    return existing;
  }

  if (existing) {
    console.log(
      `[live-session] source=${sourceConnectionId} phase=SESSION_CLOSE_BEFORE_RECREATE reason=session_changed_or_unusable`,
    );
    await closeLiveBrowserSession(sourceConnectionId).catch(() => {});
  }

  const { chromium } = await import("playwright");
  let browser: Browser;
  let context: BrowserContext;
  let page: Page;
  let ownsBrowser = true;
  let ownsPage = true;
  let reusedExistingPage = false;

  if (config.browserDebugUrl) {
    browser = await chromium.connectOverCDP(config.browserDebugUrl);
    const contexts = browser.contexts();
    if (contexts.length === 0) {
      throw new Error(`No browser contexts available at ${config.browserDebugUrl}`);
    }
    context = contexts[0];
    const existingQueuePage = pickQueuePage(context, queueUrl);
    if (existingQueuePage) {
      reusedExistingPage = true;
      console.log(
        `[live-session] source=${sourceConnectionId} phase=PAGE_REUSE reusedExistingPage=true pageUrl=${existingQueuePage.url()}`,
      );
    }
    page = existingQueuePage ?? (await context.newPage());
    ownsBrowser = false;
    ownsPage = existingQueuePage == null;
  } else {
    browser = await chromium.launch({
      headless: DEFAULT_HEADLESS,
    });
    context = await browser.newContext({
      ignoreHTTPSErrors: true,
      locale: "ru-RU",
      viewport: { width: 1365, height: 1100 },
    });
    page = await context.newPage();
  }

  if (config.accessToken.trim()) {
    await context.addCookies([
      {
        name: "access_token",
        value: config.accessToken,
        url: config.baseUrl,
        httpOnly: false,
        secure: true,
        sameSite: "Lax",
      },
    ]);
  }

  page.setDefaultTimeout(config.timeoutMs);
  const session: LiveBrowserSession = {
    sourceConnectionId,
    browser,
    context,
    page,
    ownsBrowser,
    ownsPage,
    accessToken: normalizedAccessToken,
    baseUrl: config.baseUrl,
    browserDebugUrl: config.browserDebugUrl,
    restartConfig: toRestartConfig(config),
    timeoutMs: config.timeoutMs,
    minTakeAmountRub: config.minTakeAmountRub,
    maxTakeAmountRub: config.maxTakeAmountRub,
    lastTakeAttemptAt: 0,
    queueWarmupUntil:
      Date.now() + (config.browserDebugUrl ? ATTACHED_BROWSER_QUEUE_WARMUP_MS : INITIAL_QUEUE_WARMUP_MS),
    lastQueueEventAt: 0,
    queue: [],
    knownTakeIds: new Set<string>(),
  failedTakeIds: new Map<string, number>(),
    socketAttached: false,
    cdpSession: null,
    trackedSocketRequestIds: new Set<string>(),
    directQueueSocket: null,
    directQueueConnectPromise: null,
    candidateWaiters: new Set(),
    filtersSignature: null,
    pageTakeTrackerAttached: false,
    observedManualTakeOrderIds: [],
    observedManualTakeSeen: new Set(),
    pendingBrowserRequests: new Set(),
    lastDomQueueRefreshAt: 0,
    autoRefreshTimer: null,
  };

  sessions.set(sourceConnectionId, session);
  attachSessionLifecycleWatchers(session);
  await attachSocketTracker(session);
  attachManualTakeTracker(session);
  if (!session.accessToken && session.browserDebugUrl) {
    session.accessToken = await refreshSessionAccessToken(session).catch(() => "");
  }
  if (ENABLE_DIRECT_QUEUE_SOCKET) {
    await ensureDirectQueueSocket(session);
  }

  const pageUrlBeforeReload = page.url();
  await ensureQueuePage(session, { forceReload: false });
  const pageUrlAfterReload = page.url();

  console.log(
    `[live-session] source=${sourceConnectionId} phase=SESSION_CREATED reusedExistingPage=${reusedExistingPage} ownsBrowser=${ownsBrowser} ownsPage=${ownsPage} forceReload=true pageUrlBefore=${pageUrlBeforeReload} pageUrlAfter=${pageUrlAfterReload}`,
  );

  // Start auto-refresh timer
  startAutoRefresh(session);

  await ensureQueueFilters(session);

  try {
    await session.page.evaluate(() => document.readyState);
    console.log(
      `[live-session] source=${sourceConnectionId} phase=PAGE_EVALUATE_OK pageUrl=${pageUrlAfterReload}`,
    );
  } catch (error) {
    console.warn(
      `[live-session] source=${sourceConnectionId} phase=PAGE_EVALUATE_ERROR pageUrl=${pageUrlAfterReload} error=${error instanceof Error ? error.message : "Unknown"}`,
    );
  }

  return session;
}

function startAutoRefresh(session: LiveBrowserSession) {
  if (session.autoRefreshTimer) return;
  session.autoRefreshTimer = setInterval(() => {
    if (!shouldAutoRefreshSession(session)) return;
    session.page.reload({ waitUntil: "commit", timeout: 5000 }).catch(() => {});
  }, AUTO_REFRESH_INTERVAL_MS);
}

function shouldAutoRefreshSession(session: LiveBrowserSession) {
  if (session.browserDebugUrl) {
    return false;
  }

  if (session.page.isClosed()) {
    return false;
  }

  if (session.pendingBrowserRequests.size > 0) {
    return false;
  }

  if (session.queue.length > 0) {
    return false;
  }

  const now = Date.now();
  if (session.lastTakeAttemptAt > 0 && now - session.lastTakeAttemptAt < AUTO_REFRESH_INTERVAL_MS) {
    return false;
  }

  if (session.lastQueueEventAt > 0 && now - session.lastQueueEventAt < AUTO_REFRESH_INTERVAL_MS) {
    return false;
  }

  return true;
}

async function attachSocketTracker(session: LiveBrowserSession) {
  if (session.socketAttached) return;
  session.socketAttached = true;
  const cdp = await session.context.newCDPSession(session.page);
  await cdp.send("Network.enable");

  session.cdpSession = cdp;
  session.trackedSocketRequestIds.clear();

  cdp.on("Network.webSocketCreated", (event) => {
    if (!event.url.includes(SOCKET_PATH_SEGMENT)) {
      return;
    }

    session.trackedSocketRequestIds.add(event.requestId);
    console.log(
      `[live-socket] source=${session.sourceConnectionId} state=WS_CREATED transport=browser-cdp`,
    );
  });

  cdp.on("Network.webSocketFrameReceived", (event) => {
    if (!session.trackedSocketRequestIds.has(event.requestId)) {
      return;
    }

    ingestSocketFrame(session, event.response.payloadData);
  });

  cdp.on("Network.webSocketClosed", (event) => {
    if (!session.trackedSocketRequestIds.delete(event.requestId)) {
      return;
    }

    console.warn(
      `[live-socket] source=${session.sourceConnectionId} state=DISCONNECTED transport=browser-cdp`,
    );

    if (session.trackedSocketRequestIds.size === 0) {
      console.warn(
        `[live-socket] source=${session.sourceConnectionId} state=ALL_SOCKETS_CLOSED triggering_invalidate`,
      );
      invalidateLiveBrowserSession(session, "WS_ALL_CLOSED");
    }
  });

  cdp.on("Network.webSocketFrameError", (event) => {
    if (!session.trackedSocketRequestIds.has(event.requestId)) {
      return;
    }

    console.warn(
      `[live-socket] source=${session.sourceConnectionId} state=FRAME_ERROR transport=browser-cdp message=${event.errorMessage}`,
    );
  });
}

function attachSessionLifecycleWatchers(session: LiveBrowserSession) {
  const invalidate = (state: string, message?: string) => {
    invalidateLiveBrowserSession(session, state, message);
  };

  session.page.on("close", () => {
    console.warn(
      `[live-session] source=${session.sourceConnectionId} state=PAGE_CLOSED pageUrl=${session.page.url()} isClosed=${session.page.isClosed()}`,
    );
    invalidate("PAGE_CLOSED");
  });
  session.page.on("crash", () => {
    console.error(
      `[live-session] source=${session.sourceConnectionId} state=PAGE_CRASHED pageUrl=${session.page.url()}`,
    );
    invalidate("PAGE_CRASHED");
  });
  session.context.on("close", () => {
    console.warn(
      `[live-session] source=${session.sourceConnectionId} state=CONTEXT_CLOSED`,
    );
    invalidate("CONTEXT_CLOSED");
  });
  session.browser.on("disconnected", () => {
    console.error(
      `[live-session] source=${session.sourceConnectionId} state=BROWSER_DISCONNECTED`,
    );
    invalidate("BROWSER_DISCONNECTED");
  });
}

function invalidateLiveBrowserSession(
  session: LiveBrowserSession,
  state: string,
  message?: string,
) {
  const current = sessions.get(session.sourceConnectionId);
  if (current !== session) {
    return;
  }

  sessions.delete(session.sourceConnectionId);
  session.socketAttached = false;
  session.cdpSession = null;
  session.directQueueSocket = null;
  session.directQueueConnectPromise = null;
  session.trackedSocketRequestIds.clear();
  session.queue = [];
  session.knownTakeIds.clear();
  notifyCandidateWaiters(session, "session-invalidated");

  console.warn(
    `[live-session] source=${session.sourceConnectionId} state=${state}${message ? ` message=${message}` : ""}`,
  );

  if (session.ownsBrowser && session.restartConfig != null) {
    const restartConfig = toRestartConfig(session.restartConfig);
    const sourceId = session.sourceConnectionId;

    console.warn(
      `[live-session] source=${sourceId} state=BROWSER_RESTART_SCHEDULED delayMs=3000`,
    );

    void cleanupLiveBrowserSessionResources(sourceId, session)
      .catch((error) => {
        console.warn(
          `[live-session] source=${sourceId} state=BROWSER_RESTART_CLEANUP_ERROR message=${error instanceof Error ? error.message : "Unknown cleanup error"}`,
        );
      })
      .finally(() => {
        setTimeout(() => {
          console.warn(
            `[live-session] source=${sourceId} state=BROWSER_RESTART_EXECUTING`,
          );
          void getOrCreateSession(sourceId, restartConfig).catch((error) => {
            console.error(
              `[live-session] source=${sourceId} state=BROWSER_RESTART_FAILED message=${error instanceof Error ? error.message : "Unknown restart error"}`,
            );
          });
        }, 3000);
      });
  }
}

function canReuseLiveBrowserSession(session: LiveBrowserSession) {
  if (session.page.isClosed()) {
    return false;
  }

  try {
    if (!session.browser.isConnected()) {
      return false;
    }
  } catch {
    return false;
  }

  try {
    if (!session.context.pages().includes(session.page)) {
      return false;
    }
  } catch {
    return false;
  }

  return true;
}

function getLiveBrowserSessionConfig(connection: CryptoBotConnectionConfig) {
  return {
    accessToken: connection.accessToken,
    baseUrl: getBaseUrl(connection),
    browserDebugUrl: getBrowserDebugUrl(connection),
    timeoutMs: getTimeoutMs(connection),
    minTakeAmountRub: getMinTakeAmountRub(connection),
    maxTakeAmountRub: getMaxTakeAmountRub(connection),
  };
}

export function isClosedSessionLikeError(error: unknown) {
  const message =
    typeof error === "string"
      ? error
      : error instanceof Error
        ? error.message
        : "";
  if (!message) {
    return false;
  }

  return /Target page, context or browser has been closed|Target closed|Browser has been closed|Execution context was destroyed|execution context was invalidated|Page crashed|Session closed|has been detached|Cannot find context with specified id|__name is not defined|context destroyed/i.test(
    message,
  );
}

export function shouldRetryLiveBrowserError(error: Pick<CryptoBotErrorInfo, "kind" | "message">) {
  return (
    (error.kind === "NETWORK_ERROR" && isClosedSessionLikeError(error.message ?? "")) ||
    error.kind === "CONTEXT_DESTROYED"
  );
}

async function safeAttemptDomTakeFromQueue(
  session: LiveBrowserSession,
  params: { candidateWaitMs: number },
): Promise<BrowserTakeResult | null> {
  if (!canUseDomTakeFallback(session)) {
    return null;
  }

  if (!canReuseLiveBrowserSession(session)) {
    return null;
  }

  try {
    return await attemptDomTakeFromQueue(session, params);
  } catch (error) {
    if (isClosedSessionLikeError(error)) {
      await closeLiveBrowserSession(session.sourceConnectionId).catch(() => {});
      return null;
    }
    throw error;
  }
}

async function recoverFromContextDestroyed(
  sourceConnectionId: string,
  config: {
    accessToken: string;
    baseUrl: string;
    browserDebugUrl: string | null;
    timeoutMs: number;
    minTakeAmountRub: number | null;
    maxTakeAmountRub: number | null;
  },
  metricsSeed: {
    candidateWaitMs: number;
    queueDepthBeforeTake: number;
  },
): Promise<void> {
  const recoverStart = Date.now();

  console.log(
    `[live-session] source=${sourceConnectionId} phase=SESSION_INVALIDATED reason=CONTEXT_DESTROYED`,
  );

  await closeLiveBrowserSession(sourceConnectionId).catch(() => {});

  console.log(
    `[live-session] source=${sourceConnectionId} phase=SESSION_CLOSED deltaMs=${Date.now() - recoverStart}`,
  );

  const freshSession = await getOrCreateSession(sourceConnectionId, config);

  console.log(
    `[live-session] source=${sourceConnectionId} phase=SESSION_RECREATED deltaMs=${Date.now() - recoverStart}`,
  );

  await ensureQueuePage(freshSession, { forceReload: true });

  console.log(
    `[live-session] source=${sourceConnectionId} phase=PAGE_REOPENED deltaMs=${Date.now() - recoverStart}`,
  );

  console.log(
    `[live-session] source=${sourceConnectionId} phase=DOM_RECOVERY_START deltaMs=${Date.now() - recoverStart}`,
  );

  await hydrateQueueFromDom(freshSession);

  console.log(
    `[live-session] source=${sourceConnectionId} phase=DOM_RECOVERY_READY deltaMs=${Date.now() - recoverStart} queueDepth=${freshSession.queue.length}`,
  );

  console.log(
    `[live-session] source=${sourceConnectionId} phase=TAKE_RESUMED deltaMs=${Date.now() - recoverStart} totalRecoveryMs=${Date.now() - recoverStart}`,
  );
}

async function retryTakeCandidateWithFreshSession(
  sourceConnectionId: string,
  config: {
    accessToken: string;
    baseUrl: string;
    browserDebugUrl: string | null;
    timeoutMs: number;
    minTakeAmountRub: number | null;
    maxTakeAmountRub: number | null;
  },
  candidate: PendingTakeCandidate,
  metricsSeed: {
    candidateWaitMs: number;
    queueDepthBeforeTake: number;
  },
): Promise<BrowserTakeResult | null> {
  await closeLiveBrowserSession(sourceConnectionId).catch(() => {});
  const freshSession = await getOrCreateSession(sourceConnectionId, config);
  await ensureQueuePage(freshSession, { forceReload: false });

  const requestStartedAt = Date.now();
  freshSession.lastTakeAttemptAt = requestStartedAt;
  console.log(
    `[live-capture] source=${sourceConnectionId} phase=TAKE_POST_START takeRequestId=${candidate.takeRequestId} sinceQueuedMs=${requestStartedAt - candidate.queuedAt} note=fresh_session_retry queueDepth=${metricsSeed.queueDepthBeforeTake}`,
  );
  const response = await requestJsonFromPage<Record<string, unknown>>(
    freshSession.page,
    {
      path: `/internal/v1/p2c/payments/take/${encodeURIComponent(candidate.takeRequestId)}`,
      method: "POST",
      refererPath: LIVE_QUEUE_PATH,
    },
    freshSession,
  );
  const requestFinishedAt = Date.now();
  const metrics: BrowserTakeMetrics = {
    candidateWaitMs: metricsSeed.candidateWaitMs,
    queueDepthBeforeTake: metricsSeed.queueDepthBeforeTake,
    queuedAgeMs: Math.max(0, requestStartedAt - candidate.queuedAt),
    requestDurationMs: requestFinishedAt - requestStartedAt,
    totalTakeLatencyMs: Math.max(0, requestFinishedAt - candidate.queuedAt),
    throttleSkipMs: null,
  };

  if (!response.ok) {
    if (response.error.httpStatus === 400 || response.error.httpStatus === 409) {
      return {
        ok: true,
        state: "MISSED",
        metrics,
        takeRequestId: candidate.takeRequestId,
        candidate,
      };
    }
    return null;
  }

  return {
    ok: true,
    state: "TAKEN",
    metrics,
    externalOrderId: resolveTakenExternalOrderId(response.data, candidate) ?? undefined,
    takeRequestId: candidate.takeRequestId,
    candidate,
  };
}

function attachManualTakeTracker(session: LiveBrowserSession) {
  if (session.pageTakeTrackerAttached) return;
  session.pageTakeTrackerAttached = true;

  session.page.on("response", async (response) => {
    try {
      const request = response.request();
      if (
        request.method() !== "POST" ||
        !response.url().includes("/internal/v1/p2c/payments/take/")
      ) {
        return;
      }

      if (!response.ok()) {
        return;
      }

      const text = await response.text().catch(() => "");
      if (!text) {
        return;
      }

      let payload: unknown = null;
      try {
        payload = JSON.parse(text);
      } catch {
        return;
      }

      const externalOrderId = extractTakeResponseOrderId(payload);
      if (!externalOrderId) {
        return;
      }

      if (session.observedManualTakeSeen.has(externalOrderId)) {
        return;
      }

      session.observedManualTakeSeen.add(externalOrderId);
      session.observedManualTakeOrderIds.push(externalOrderId);
      console.log(
        `[live-manual-take] source=${session.sourceConnectionId} externalOrderId=${externalOrderId}`,
      );
      signalIngestionWake("browser-manual-take-response");
    } catch (error) {
      console.warn(
        `[live-manual-take] source=${session.sourceConnectionId} state=ERROR message=${error instanceof Error ? error.message : "Unknown manual take tracker error"}`,
      );
    }
  });
}

function buildAccessTokenCookie(accessToken: string) {
  return `access_token=${normalizeAccessTokenValue(accessToken)}`;
}

async function ensureDirectQueueSocket(session: LiveBrowserSession) {
  if (!ENABLE_DIRECT_QUEUE_SOCKET) {
    return;
  }

  if (session.browserDebugUrl) {
    session.accessToken = await refreshSessionAccessToken(session, { force: true }).catch(() => session.accessToken);
  }

  const existing = session.directQueueSocket;
  if (existing && existing.readyState === existing.OPEN) {
    return;
  }

  if (existing) {
    try {
      existing.close();
    } catch {
      // no-op
    }
    session.directQueueSocket = null;
  }

  if (!session.directQueueConnectPromise) {
    session.directQueueConnectPromise = new Promise<void>((resolve) => {
      let settled = false;
      let connected = false;
      let socket: NodeWebSocket | null = null;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        session.directQueueConnectPromise = null;
        resolve();
      };

      const timeout = setTimeout(() => {
        console.warn(
          `[live-socket] source=${session.sourceConnectionId} state=CONNECT_TIMEOUT transport=websocket`,
        );
        try {
          socket?.close();
        } catch {
          // no-op
        }
        finish();
      }, DIRECT_QUEUE_CONNECT_TIMEOUT_MS);

      const socketUrl = `${toWebSocketOrigin(session.baseUrl)}${SOCKET_PATH_SEGMENT}?EIO=4&transport=websocket`;

      if (SOCKET_BENCH_LOG) {
        socketBenchConnectStart = Date.now();
      }

      void import("ws")
        .then(({ WebSocket }) => {
          socket = new WebSocket(socketUrl, {
            headers: {
              Cookie: buildAccessTokenCookie(session.accessToken),
              Origin: session.baseUrl,
              Referer: `${session.baseUrl}${LIVE_QUEUE_PATH}`,
              Accept: "*/*",
              "User-Agent":
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36",
            },
            handshakeTimeout: session.timeoutMs,
          });
          const ws = socket;

          session.directQueueSocket = ws;

          ws.on("open", () => {
            const connectMs = SOCKET_BENCH_LOG ? Date.now() - socketBenchConnectStart : 0;
            if (SOCKET_BENCH_LOG && connectMs > 0) {
              console.log(`[socket-bench] source=${session.sourceConnectionId} connectMs=${connectMs}`);
            }
            console.log(
              `[live-socket] source=${session.sourceConnectionId} state=WS_OPEN transport=websocket`,
            );
          });

          ws.on("message", (data) => {
            const frame = typeof data === "string" ? data : data.toString();
            if (frame.startsWith("0")) {
              ws.send(SOCKET_CONNECTED_PREFIX);
              return;
            }

            if (frame === "2") {
              ws.send("3");
              return;
            }

            if (frame.startsWith(SOCKET_CONNECTED_PREFIX)) {
              if (!connected) {
                connected = true;
                console.log(
                  `[live-socket] source=${session.sourceConnectionId} state=CONNECTED transport=websocket`,
                );
                ws.send(SOCKET_LIST_INITIALIZE_FRAME);
                console.log(
                  `[live-socket] source=${session.sourceConnectionId} state=INITIALIZED transport=websocket`,
                );
                finish();
              }
              return;
            }

            ingestSocketFrame(session, frame);
          });

          ws.on("close", (code, reason) => {
            const reasonText =
              typeof reason === "string" ? reason : Buffer.from(reason).toString("utf8");
            console.warn(
              `[live-socket] source=${session.sourceConnectionId} state=DISCONNECTED code=${code} reason=${reasonText || "n/a"}`,
            );
            if (session.directQueueSocket === ws) {
              session.directQueueSocket = null;
            }
            finish();
          });

          ws.on("error", (error) => {
            console.warn(
              `[live-socket] source=${session.sourceConnectionId} state=CONNECT_ERROR message=${error.message}`,
            );
            if (!connected) {
              finish();
            }
          });
        })
        .catch((error) => {
          console.warn(
            `[live-socket] source=${session.sourceConnectionId} state=CONNECT_ERROR message=${error instanceof Error ? error.message : "Failed to load ws"}`,
          );
          finish();
        });
    });
  }

  await session.directQueueConnectPromise;
}

function ingestSocketFrame(session: LiveBrowserSession, rawFrame: string) {
  const parsed = parseSocketFrame(rawFrame);
  if (!parsed) return;

  const [eventName, payload] = parsed;
  ingestSocketEvent(session, eventName, payload);
}

function ingestSocketEvent(session: LiveBrowserSession, eventName: string, payload: unknown) {
  if (SOCKET_BENCH_LOG) {
    socketBenchLastEvent = Date.now();
  }
  
  if (eventName === "list:snapshot" && Array.isArray(payload)) {
    session.lastQueueEventAt = Date.now();
    const snapshot = filterAndDedupePendingTakeCandidates(
      payload.map((item) => toPendingTakeCandidate(item)),
      {
        minTakeAmountRub: session.minTakeAmountRub,
        maxTakeAmountRub: session.maxTakeAmountRub,
      },
    );
    session.queue = snapshot;
    session.knownTakeIds = new Set(snapshot.map((item) => item.takeRequestId));
    if (snapshot.length > 0) {
      const first = snapshot[0];
      const eventLatencyMs = SOCKET_BENCH_LOG ? Date.now() - socketBenchLastEvent : 0;
      if (SOCKET_BENCH_LOG && socketBenchSnapshot > 0 && eventLatencyMs > 0) {
        console.log(`[socket-bench] source=${session.sourceConnectionId} eventLatencyMs=${eventLatencyMs} event=SNAPSHOT`);
      }
      socketBenchSnapshot = Date.now();
      console.log(
        `[live-queue] source=${session.sourceConnectionId} event=SNAPSHOT queueDepth=${session.queue.length}`,
      );
      console.log(
        `[live-capture] source=${session.sourceConnectionId} phase=SOCKET_SNAPSHOT socketEvent=list:snapshot firstTakeRequestId=${first?.takeRequestId ?? "n/a"} socketSeenAtMs=${first?.queuedAt ?? "n/a"} queueDepth=${session.queue.length}`,
      );
      for (const item of snapshot) {
        console.log(
          `[first-seen] source=${session.sourceConnectionId} channel=WEBSOCKET externalOrderId=n/a takeRequestId=${item.takeRequestId} brand=${item.brandName ?? "n/a"} amount=${item.amountFiat ?? "n/a"} deltaMs=0`,
        );
      }
      notifyCandidateWaiters(session);
    }
    return;
  }

  if (eventName !== "list:update" || !Array.isArray(payload)) {
    return;
  }

  session.lastQueueEventAt = Date.now();

  for (const operation of payload) {
    if (!operation || typeof operation !== "object") continue;
    const record = operation as Record<string, unknown>;
    const op = String(record.op ?? "");

    if (op === "add") {
      const [candidate] = filterAndDedupePendingTakeCandidates(
        [toPendingTakeCandidate(record.data)],
        {
          minTakeAmountRub: session.minTakeAmountRub,
          maxTakeAmountRub: session.maxTakeAmountRub,
        },
      );
      if (!candidate || session.knownTakeIds.has(candidate.takeRequestId)) {
        continue;
      }

      session.queue.unshift(candidate);
      session.knownTakeIds.add(candidate.takeRequestId);
      const addLatencyMs = SOCKET_BENCH_LOG ? Date.now() - socketBenchLastEvent : 0;
      if (SOCKET_BENCH_LOG && addLatencyMs > 0) {
        console.log(`[socket-bench] source=${session.sourceConnectionId} eventLatencyMs=${addLatencyMs} event=ADD`);
      }
      console.log(
        `[live-queue] source=${session.sourceConnectionId} event=ADD takeRequestId=${candidate.takeRequestId} brand=${candidate.brandName ?? "n/a"} amount=${candidate.amountFiat ?? "n/a"} queueDepth=${session.queue.length} socketSeenAtMs=${candidate.queuedAt}`,
      );
      console.log(
        `[live-capture] source=${session.sourceConnectionId} phase=SOCKET_ADD socketEvent=list:update takeRequestId=${candidate.takeRequestId} socketSeenAtMs=${candidate.queuedAt} queueDepth=${session.queue.length}`,
      );
      console.log(
        `[first-seen] source=${session.sourceConnectionId} channel=WEBSOCKET externalOrderId=n/a takeRequestId=${candidate.takeRequestId} brand=${candidate.brandName ?? "n/a"} amount=${candidate.amountFiat ?? "n/a"} deltaMs=0`,
      );
      notifyCandidateWaiters(session);
      continue;
    }

    if (op === "remove") {
      const pos = typeof record.pos === "number" ? record.pos : Number.NaN;
      if (!Number.isFinite(pos) || pos < 0 || pos >= session.queue.length) {
        continue;
      }

      const [removed] = session.queue.splice(pos, 1);
      if (removed) {
        session.knownTakeIds.delete(removed.takeRequestId);
      }
    }
  }
}

async function getNextTakeCandidate(session: LiveBrowserSession) {
  if (session.queue.length > 0) {
    return dequeueCandidate(session);
  }

  const needsInitialWarmup =
    session.lastQueueEventAt === 0 &&
    Date.now() < session.queueWarmupUntil;
  const remainingWarmupMs = Math.max(0, session.queueWarmupUntil - Date.now());
  const waitMs = needsInitialWarmup
    ? Math.min(DEFAULT_CANDIDATE_WAIT_MS, remainingWarmupMs || DEFAULT_CANDIDATE_WAIT_MS)
    : DEFAULT_CANDIDATE_WAIT_MS;

  await waitForNextCandidate(session, waitMs);
  if (session.queue.length === 0 && canUseDomTakeFallback(session)) {
    await hydrateQueueFromDom(session);
  }
  return dequeueCandidate(session);
}

async function hydrateQueueFromDom(session: LiveBrowserSession) {
  const scanStart = Date.now();

  if (session.page.isClosed()) {
    console.warn(
      `[live-queue] source=${session.sourceConnectionId} phase=DOM_SCAN_SKIP pageClosed=true`,
    );
    return [];
  }

  const directCandidates = await collectDomQueueCandidates(session);
  const scanMs = Date.now() - scanStart;

  console.log(
    `[live-queue] source=${session.sourceConnectionId} phase=DOM_SCAN_DONE candidates=${directCandidates.length} scanMs=${scanMs} pageUrl=${session.page.url()}`,
  );

  if (directCandidates.length > 0) {
    applyDomQueueSnapshot(session, directCandidates, "DOM_SNAPSHOT");
    for (const c of directCandidates) {
      console.log(
        `[first-seen] source=${session.sourceConnectionId} channel=DOM externalOrderId=n/a takeRequestId=${c.takeRequestId ?? "n/a"} brand=n/a amount=${c.amountFiat ?? "n/a"} deltaMs=0`,
      );
    }
    return directCandidates;
  }

  if (!shouldForceReloadHeadlessQueue(session)) {
    console.log(
      `[live-queue] source=${session.sourceConnectionId} phase=DOM_SCAN_EMPTY skipReload=true`,
    );
    return [];
  }

  session.lastDomQueueRefreshAt = Date.now();
  await ensureQueuePage(session, { forceReload: true });
  await session.page.waitForTimeout(HEADLESS_DOM_QUEUE_RENDER_WAIT_MS).catch(() => {});

  const refreshedCandidates = await collectDomQueueCandidates(session);
  if (refreshedCandidates.length > 0) {
    applyDomQueueSnapshot(session, refreshedCandidates, "DOM_RELOAD");
  }

  return refreshedCandidates;
}

function shouldForceReloadHeadlessQueue(session: LiveBrowserSession) {
  if (session.browserDebugUrl) {
    return false;
  }

  const now = Date.now();
  if (now - session.lastDomQueueRefreshAt < HEADLESS_DOM_QUEUE_REFRESH_INTERVAL_MS) {
    return false;
  }

  if (session.lastQueueEventAt === 0) {
    return true;
  }

  return now - session.lastQueueEventAt >= HEADLESS_DOM_QUEUE_REFRESH_INTERVAL_MS;
}

async function collectDomQueueCandidates(session: LiveBrowserSession) {
  try {
    return await collectDomDirectTakeCandidatesSafe(session);
  } catch (error) {
    if (isClosedSessionLikeError(error)) {
      throw error;
    }
  }

  try {
    return await collectDomDirectTakeCandidates(session);
  } catch (error) {
    if (isClosedSessionLikeError(error)) {
      throw error;
    }
  }

  return [];
}

function applyDomQueueSnapshot(
  session: LiveBrowserSession,
  candidates: PendingTakeCandidate[],
  event: "DOM_SNAPSHOT" | "DOM_RELOAD",
) {
  for (const candidate of candidates) {
    if (!session.knownTakeIds.has(candidate.takeRequestId)) {
      session.knownTakeIds.add(candidate.takeRequestId);
    }
  }
  session.queue = [...candidates];
  session.lastQueueEventAt = Date.now();
  console.log(
    `[live-queue] source=${session.sourceConnectionId} event=${event} queueDepth=${session.queue.length}`,
  );
  notifyCandidateWaiters(session);
}

async function collectDomDirectTakeCandidates(session: LiveBrowserSession) {
  const candidates = await session.page.evaluate(
    ({ minAmountRub, maxAmountRub }) => {
      const out: Array<{
        takeRequestId: string;
        provider?: string | null;
        brandName?: string | null;
        amountFiat?: string | null;
        payload?: string | null;
        url?: string | null;
        queuedAt: number;
      }> = [];

      const buttons = Array.from(document.querySelectorAll("button"));
      for (const button of buttons) {
        const text = (button.textContent ?? "").replace(/\s+/g, " ").trim();
        if (!text.includes("₽") && !text.includes("RUB")) {
          continue;
        }

        let item: Record<string, unknown> | null = null;
        let current: Element | null = button;
        while (current && !item) {
          const currentRecord = current as unknown as Record<string, unknown>;
          const reactFiberKey = Object.keys(currentRecord).find((key) => key.includes("__reactFiber"));
          let fiber = reactFiberKey
            ? (currentRecord[reactFiberKey] as { memoizedProps?: Record<string, unknown>; return?: unknown } | undefined)
            : undefined;

          for (let depth = 0; fiber && depth < 12; depth += 1) {
            const nextItem = fiber.memoizedProps?.item;
            if (nextItem && typeof nextItem === "object") {
              item = nextItem as Record<string, unknown>;
              break;
            }
            fiber = fiber.return as { memoizedProps?: Record<string, unknown>; return?: unknown } | undefined;
          }

          current = current.parentElement;
        }
        if (!item) {
          continue;
        }

        const takeRequestId = typeof item.id === "string" ? item.id.trim() : "";
        if (!takeRequestId) {
          continue;
        }

        const amountRaw =
          typeof item.in_amount === "string" || typeof item.in_amount === "number"
            ? String(item.in_amount)
            : null;
        const normalized = String(amountRaw).replace(/\s+/g, "").replace(",", ".");
        const parsed = Number(normalized);
        const amountValue = Number.isFinite(parsed) ? parsed : null;
        if (amountValue == null) {
          continue;
        }
        if (minAmountRub != null && amountValue < minAmountRub) {
          continue;
        }
        if (maxAmountRub != null && amountValue > maxAmountRub) {
          continue;
        }

        out.push({
          takeRequestId,
          provider: typeof item.provider === "string" ? item.provider : null,
          brandName: typeof item.brand_name === "string" ? item.brand_name : null,
          amountFiat: amountRaw,
          payload: typeof item.payload === "string" ? item.payload : null,
          url: typeof item.url === "string" ? item.url : null,
          queuedAt: Date.now(),
        });
      }

      return out;
    },
    {
      minAmountRub: session.minTakeAmountRub,
      maxAmountRub: session.maxTakeAmountRub,
    },
  );

  const values = filterAndDedupePendingTakeCandidates(candidates);
  const logLine = formatLiveCandidateLog({
    sourceConnectionId: session.sourceConnectionId,
    state: "CANDIDATES",
    candidates: values,
  });
  if (logLine) {
    console.log(logLine);
  }

  return values;
}

async function collectDomDirectTakeCandidatesSafe(session: LiveBrowserSession) {
  const candidates = await session.page.evaluate(
    ({ minAmountRub, maxAmountRub }) => {
      const fastOut = [];
      const fastButtons = document.querySelectorAll("button");
      for (let index = 0; index < fastButtons.length; index += 1) {
        const button = fastButtons[index];
        const text = (button.textContent || "").replace(/\s+/g, " ").trim();
        if (!text) continue;

        let item: Record<string, unknown> | null = null;
        let current: Element | null = button;
        while (current && !item) {
          const currentRecord = current as unknown as Record<string, unknown>;
          const reactFiberKey = Object.keys(currentRecord).find((key) => key.includes("__reactFiber"));
          let fiber = reactFiberKey
            ? (currentRecord[reactFiberKey] as { memoizedProps?: Record<string, unknown>; return?: unknown } | undefined)
            : undefined;

          for (let depth = 0; fiber && depth < 16; depth += 1) {
            const props = fiber.memoizedProps;
            if (props?.item && typeof props.item === "object") {
              item = props.item as Record<string, unknown>;
              break;
            }
            if (typeof props?.id === "string" && (props?.in_amount != null || props?.amount != null)) {
              item = props as Record<string, unknown>;
              break;
            }
            fiber = fiber.return as { memoizedProps?: Record<string, unknown>; return?: unknown } | undefined;
          }

          current = current.parentElement;
        }
        if (!item) continue;

        const takeRequestId = typeof item.id === "string" ? item.id.trim() : "";
        if (!takeRequestId) continue;

        const amountRaw =
          typeof item.in_amount === "string" || typeof item.in_amount === "number"
            ? String(item.in_amount)
            : typeof item.amount === "string" || typeof item.amount === "number"
              ? String(item.amount)
              : null;
        if (!amountRaw) continue;

        const normalized = String(amountRaw).replace(/\s+/g, "").replace(",", ".");
        const parsed = Number(normalized);
        const amountValue = Number.isFinite(parsed) ? parsed : null;
        if (amountValue == null) continue;
        if (minAmountRub != null && amountValue < minAmountRub) continue;
        if (maxAmountRub != null && amountValue > maxAmountRub) continue;

        fastOut.push({
          takeRequestId,
          provider: typeof item.provider === "string" ? item.provider : null,
          brandName: typeof item.brand_name === "string" ? item.brand_name : null,
          amountFiat: amountRaw,
          payload: typeof item.payload === "string" ? item.payload : null,
          url: typeof item.url === "string" ? item.url : null,
          queuedAt: Date.now(),
        });
      }

      if (fastOut.length > 0) {
        return fastOut;
      }

      const out = [];
      const buttons = document.querySelectorAll("button");

      for (let index = 0; index < buttons.length; index += 1) {
        const button = buttons[index];
        const text = (button.textContent || "").replace(/\s+/g, " ").trim();
        if (!text || !/оплатить/i.test(text)) {
          continue;
        }

        let current: HTMLElement | null = button;
        let item = null;
        while (current && !item) {
          const currentRecord = current as unknown as Record<string, any>;
          const keys = Object.keys(currentRecord);
          let reactFiberKey = null;
          for (let keyIndex = 0; keyIndex < keys.length; keyIndex += 1) {
            if (keys[keyIndex].includes("__reactFiber")) {
              reactFiberKey = keys[keyIndex];
              break;
            }
          }

          let fiber = reactFiberKey ? currentRecord[reactFiberKey] : null;
          for (let depth = 0; fiber && depth < 12; depth += 1) {
            if (fiber.memoizedProps && fiber.memoizedProps.item && typeof fiber.memoizedProps.item === "object") {
              item = fiber.memoizedProps.item;
              break;
            }
            fiber = fiber.return;
          }

          current = current.parentElement;
        }

        if (!item) {
          continue;
        }

        const takeRequestId = typeof item.id === "string" ? item.id.trim() : "";
        if (!takeRequestId) {
          continue;
        }

        const amountRaw =
          typeof item.in_amount === "string" || typeof item.in_amount === "number"
            ? String(item.in_amount)
            : null;
        if (!amountRaw) {
          continue;
        }

        const normalized = amountRaw.replace(/\s+/g, "").replace(",", ".");
        const amountValue = Number(normalized);
        if (!Number.isFinite(amountValue)) {
          continue;
        }
        if (minAmountRub != null && amountValue < minAmountRub) {
          continue;
        }
        if (maxAmountRub != null && amountValue > maxAmountRub) {
          continue;
        }

        out.push({
          takeRequestId,
          provider: typeof item.provider === "string" ? item.provider : null,
          brandName: typeof item.brand_name === "string" ? item.brand_name : null,
          amountFiat: amountRaw,
          payload: typeof item.payload === "string" ? item.payload : null,
          url: typeof item.url === "string" ? item.url : null,
          queuedAt: Date.now(),
        });
      }

      return out;
    },
    {
      minAmountRub: session.minTakeAmountRub,
      maxAmountRub: session.maxTakeAmountRub,
    },
  );

  const values = filterAndDedupePendingTakeCandidates(candidates);
  const logLine = formatLiveCandidateLog({
    sourceConnectionId: session.sourceConnectionId,
    state: "SAFE_CANDIDATES",
    candidates: values,
  });
  if (logLine) {
    console.log(logLine);
  }

  return values;
}

function dequeueCandidate(session: LiveBrowserSession) {
  while (session.queue.length > 0) {
    const candidate = session.queue.shift() ?? null;
    if (!candidate) continue;
    session.knownTakeIds.delete(candidate.takeRequestId);
    if (Date.now() - candidate.queuedAt > 30_000) {
      continue;
    }
    return candidate;
  }

  return null;
}

type DomTakeCandidate = {
  domIndex: number;
  amountFiat: string | null;
  queuedAt: number;
  takeRequestId?: string | null;
};

type DomHandleTakeCandidate = DomTakeCandidate & {
  button: Locator;
  candidateCount: number;
};

async function attemptDomTakeFromQueue(
  session: LiveBrowserSession,
  params: { candidateWaitMs: number },
): Promise<BrowserTakeResult | null> {
  const domStart = Date.now();
  const domCandidate = await findDomTakeCandidateHandle(session);
  if (!domCandidate) {
    return null;
  }

  const queueDepthBeforeTake = domCandidate.candidateCount;
  const candidateRef = {
    takeRequestId: domCandidate.takeRequestId ?? `dom:${domCandidate.domIndex}`,
    amountFiat: domCandidate.amountFiat,
    queuedAt: domCandidate.queuedAt,
  };

  if (domCandidate.takeRequestId) {
    const requestStartedAt = Date.now();
    session.lastTakeAttemptAt = requestStartedAt;

    const failedCount = session.failedTakeIds.get(domCandidate.takeRequestId) ?? 0;
    if (failedCount >= MAX_TAKE_ATTEMPTS_PER_ORDER) {
      console.log(`[live-take] source=${session.sourceConnectionId} phase=SKIP_MAX_ATTEMPTS takeRequestId=${domCandidate.takeRequestId} failedCount=${failedCount}`);
      return null;
    }

    const response = await requestJsonFromPage<Record<string, unknown>>(
      session.page,
      {
        path: `/internal/v1/p2c/payments/take/${encodeURIComponent(domCandidate.takeRequestId)}`,
        method: "POST",
        refererPath: LIVE_QUEUE_PATH,
      },
      session,
    );

    const finishedAt = Date.now();
    const domScanMs = requestStartedAt - domStart;
    const takeMs = finishedAt - requestStartedAt;
    console.log(
      `[live-timing] source=${session.sourceConnectionId} result=DOM_TAKE totalMs=${finishedAt - domStart} domScanMs=${domScanMs} takeMs=${takeMs} candidateCount=${domCandidate.candidateCount}`,
    );
    const metrics: BrowserTakeMetrics = {
      candidateWaitMs: params.candidateWaitMs,
      queueDepthBeforeTake,
      queuedAgeMs: Math.max(0, requestStartedAt - domCandidate.queuedAt),
      requestDurationMs: finishedAt - requestStartedAt,
      totalTakeLatencyMs: finishedAt - domCandidate.queuedAt,
      throttleSkipMs: null,
    };

    if (!response.ok) {
      const currentFailed = session.failedTakeIds.get(domCandidate.takeRequestId) ?? 0;
      session.failedTakeIds.set(domCandidate.takeRequestId, currentFailed + 1);
      session.failedTakeIds.set(domCandidate.takeRequestId + '_time', Date.now());
      
      if (response.error.httpStatus === 400 || response.error.httpStatus === 409) {
        session.queue.shift();
        session.knownTakeIds.add(domCandidate.takeRequestId);
        return {
          ok: true,
          state: "MISSED",
          metrics,
          candidate: candidateRef,
        };
      }

      return {
        ok: false,
        error: response.error,
      };
    }

    return {
      ok: true,
      state: "TAKEN",
      metrics,
      externalOrderId: extractTakeResponseOrderId(response.data) ?? undefined,
      takeRequestId: domCandidate.takeRequestId,
      candidate: candidateRef,
    };
  }

  if (!canUseDomClickFallback(session)) {
    return null;
  }

  const clickStartedAt = Date.now();
  session.lastTakeAttemptAt = clickStartedAt;

  const takeResponsePromise = session.page
    .waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        response.url().includes("/internal/v1/p2c/payments/take/"),
      { timeout: Math.min(session.timeoutMs, 5_000) },
    )
    .catch(() => null);

  const navigationPromise = session.page
    .waitForURL(/\/p2c\/orders\/\d+/, { timeout: Math.min(session.timeoutMs, 5_000) })
    .then(() => session.page.url())
    .catch(() => null);

  try {
    await domCandidate.button.click({
      timeout: Math.min(session.timeoutMs, 5_000),
    });
  } catch {
    return {
      ok: true,
      state: "MISSED",
      metrics: {
        candidateWaitMs: params.candidateWaitMs,
        queueDepthBeforeTake,
        queuedAgeMs: null,
        requestDurationMs: null,
        totalTakeLatencyMs: null,
        throttleSkipMs: null,
      },
    };
  }

  const [takeResponse, navigatedUrl] = await Promise.all([takeResponsePromise, navigationPromise]);
  const finishedAt = Date.now();
  const domScanMs = clickStartedAt - domStart;
  const clickMs = finishedAt - clickStartedAt;
  console.log(
    `[live-timing] source=${session.sourceConnectionId} result=DOM_CLICK totalMs=${finishedAt - domStart} domScanMs=${domScanMs} clickMs=${clickMs} candidateCount=${domCandidate.candidateCount}`,
  );

  const metrics: BrowserTakeMetrics = {
    candidateWaitMs: params.candidateWaitMs,
    queueDepthBeforeTake,
    queuedAgeMs: Math.max(0, clickStartedAt - domCandidate.queuedAt),
    requestDurationMs: finishedAt - clickStartedAt,
    totalTakeLatencyMs: finishedAt - domCandidate.queuedAt,
    throttleSkipMs: null,
  };

  const externalOrderId =
    extractExternalOrderIdFromUrl(navigatedUrl) ??
    extractExternalOrderIdFromUrl(session.page.url()) ??
    null;

  if (takeResponse) {
    if (!takeResponse.ok()) {
      const status = takeResponse.status();
      if (status === 400 || status === 409) {
        return {
          ok: true,
          state: "MISSED",
          metrics,
          candidate: candidateRef,
        };
      }

      return {
        ok: false,
        error: classifyHttpError(status, "DOM take request failed"),
      };
    }

    return {
      ok: true,
      state: "TAKEN",
      metrics,
      externalOrderId: externalOrderId ?? undefined,
      candidate: candidateRef,
    };
  }

  if (externalOrderId) {
    return {
      ok: true,
      state: "TAKEN",
      metrics,
      externalOrderId,
      candidate: candidateRef,
    };
  }

  return {
    ok: true,
    state: "MISSED",
    metrics,
    candidate: candidateRef,
  };
}

function canUseDomClickFallback(session: LiveBrowserSession) {
  return canUseDomTakeFallback(session);
}

function canUseDomTakeFallback(session: LiveBrowserSession) {
  return ENABLE_DOM_CLICK_FALLBACK || Boolean(session.browserDebugUrl);
}

async function findDomTakeCandidateHandle(
  session: LiveBrowserSession,
): Promise<DomHandleTakeCandidate | null> {
  const candidates: DomHandleTakeCandidate[] = [];
  const paySpans = session.page.locator("span").filter({ hasText: /^Оплатить$/ });
  const paySpanCount = await paySpans.count();

  for (let index = 0; index < paySpanCount; index += 1) {
    const span = paySpans.nth(index);
    const rect = await span.boundingBox().catch(() => null);
    if (!rect || rect.width <= 0 || rect.height <= 0) {
      continue;
    }

    const spanText = ((await span.textContent().catch(() => "")) ?? "")
      .replace(/\s+/g, " ")
      .trim();
    if (!/\u043e\u043f\u043b\u0430\u0442\u0438\u0442\u044c/i.test(spanText)) {
      continue;
    }

    const payButton = span
      .locator("xpath=ancestor::button[contains(@class,'_itemButton_1ebo5_54')][1]")
      .first();
    const payButtonRect = await payButton.boundingBox().catch(() => null);
    if (!payButtonRect || payButtonRect.width <= 0 || payButtonRect.height <= 0) {
      continue;
    }

    let containerText = ((await span
      .locator("xpath=ancestor::*[contains(@class,'_itemVisible_1ebo5_6') or contains(@class,'_item_1ebo5_1')][1]")
      .first()
      .textContent()
      .catch(() => "")) ?? "")
      .replace(/\s+/g, " ")
      .trim();

    if (!/(\d[\d\s.,]*)\s*(?:\u20BD|RUB)/i.test(containerText)) {
      containerText = ((await span
        .locator("xpath=ancestor-or-self::*[@role='listitem'][1]")
        .first()
        .textContent()
        .catch(() => "")) ?? "")
        .replace(/\s+/g, " ")
        .trim();
    }
    if (!containerText) {
      containerText = ((await span
        .locator("xpath=..")
        .first()
        .textContent()
        .catch(() => "")) ?? "")
        .replace(/\s+/g, " ")
        .trim();
    }

    const amountMatch = containerText.match(/(\d[\d\s.,]*)\s*(?:\u20BD|RUB)/i);
    const amountRaw = amountMatch?.[1] ?? null;
    if (!amountRaw) {
      continue;
    }

    const normalized = amountRaw.replace(/\s+/g, "").replace(",", ".");
    const parsed = Number(normalized);
    const amountValue = Number.isFinite(parsed) ? parsed : null;
    if (amountValue == null) {
      continue;
    }
    if (session.minTakeAmountRub != null && amountValue < session.minTakeAmountRub) {
      continue;
    }
    if (session.maxTakeAmountRub != null && amountValue > session.maxTakeAmountRub) {
      continue;
    }

    candidates.push({
      button: payButton,
      candidateCount: 0,
      domIndex: index,
      amountFiat: amountRaw,
      queuedAt: Date.now(),
      takeRequestId: await extractTakeRequestIdFromElement(span),
    });
  }

  if (candidates.length === 0) {
    const buttons = session.page.locator("button");
    const buttonCount = await buttons.count();

    for (let index = 0; index < buttonCount; index += 1) {
      const button = buttons.nth(index);
      const rect = await button.boundingBox().catch(() => null);
      if (!rect || rect.width <= 0 || rect.height <= 0) {
        continue;
      }

      const buttonText = ((await button.textContent().catch(() => "")) ?? "")
        .replace(/\s+/g, " ")
        .trim();
      const buttonClassName = ((await button.getAttribute("class").catch(() => "")) ?? "").trim();
      const looksLikeOrderCard = buttonClassName.includes("_itemContent_1ebo5_25");
      if (!looksLikeOrderCard) {
        continue;
      }

      const amountMatch = buttonText.match(/(\d[\d\s.,]*)\s*(?:\u20BD|RUB)/i);
      const amountRaw = amountMatch?.[1] ?? null;
      if (!amountRaw) {
        continue;
      }

      const normalized = amountRaw.replace(/\s+/g, "").replace(",", ".");
      const parsed = Number(normalized);
      const amountValue = Number.isFinite(parsed) ? parsed : null;
      if (amountValue == null) {
        continue;
      }
      if (session.minTakeAmountRub != null && amountValue < session.minTakeAmountRub) {
        continue;
      }
      if (session.maxTakeAmountRub != null && amountValue > session.maxTakeAmountRub) {
        continue;
      }

      candidates.push({
        button,
        candidateCount: 0,
        domIndex: index,
        amountFiat: amountRaw,
        queuedAt: Date.now(),
        takeRequestId: await extractTakeRequestIdFromElement(button),
      });
    }
  }

  if (candidates.length === 0) {
    return null;
  }

  const candidateCount = candidates.length;
  const [firstCandidate] = candidates;

  return {
    ...firstCandidate,
    candidateCount,
  };
}

async function extractTakeRequestIdFromElement(locator: Locator) {
  return locator.evaluate((element) => {
    const findItem = (start: Element | null) => {
      let current: Element | null = start;
      while (current) {
        const record = current as unknown as Record<string, unknown>;
        const fiberKey = Object.keys(record).find((key) => key.includes("__reactFiber"));
        let fiber = fiberKey
          ? (record[fiberKey] as { memoizedProps?: Record<string, unknown>; return?: unknown } | undefined)
          : undefined;

        for (let depth = 0; fiber && depth < 18; depth += 1) {
          const props = fiber.memoizedProps;
          if (props?.item && typeof props.item === "object") {
            return props.item as Record<string, unknown>;
          }
          fiber = fiber.return as { memoizedProps?: Record<string, unknown>; return?: unknown } | undefined;
        }

        current = current.parentElement;
      }

      return null;
    };

    const item = findItem(element);
    const id = item && typeof item.id === "string" ? item.id.trim() : "";
    return id || null;
  }).catch(() => null);
}

async function markDomTakeCandidate(session: LiveBrowserSession): Promise<DomTakeCandidate | null> {
  return session.page.evaluate(
    ({ minAmountRub, maxAmountRub }) => {
      const marker = "data-codex-take-candidate";
      for (const element of Array.from(document.querySelectorAll(`button[${marker}="1"]`))) {
        element.removeAttribute(marker);
      }

      const buttons = Array.from(document.querySelectorAll("button"));
      for (let index = 0; index < buttons.length; index += 1) {
        const button = buttons[index] as HTMLButtonElement;
        const rect = button.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) {
          continue;
        }

        const buttonText = (button.textContent ?? "").replace(/\s+/g, " ").trim();
        if (!/\u043e\u043f\u043b\u0430\u0442\u0438\u0442\u044c/i.test(buttonText)) {
          continue;
        }

        const container =
          button.closest('[role="listitem"]') ??
          button.parentElement ??
          button;
        const containerText = (container?.textContent ?? "").replace(/\s+/g, " ").trim();
        const amountMatch = containerText.match(/(\d[\d\s.,]*)\s*(?:\u20BD|RUB)/i);
        const amountRaw = amountMatch?.[1] ?? null;
        if (!amountRaw) {
          continue;
        }
        const normalized = amountRaw.replace(/\s+/g, "").replace(",", ".");
        const parsed = Number(normalized);
        const amountValue = Number.isFinite(parsed) ? parsed : null;
        if (amountValue == null) {
          continue;
        }
        if (minAmountRub != null && amountValue < minAmountRub) {
          continue;
        }
        if (maxAmountRub != null && amountValue > maxAmountRub) {
          continue;
        }

        button.setAttribute(marker, "1");
        return {
          domIndex: index,
          amountFiat: amountRaw,
          queuedAt: Date.now(),
        };
      }

      for (let index = 0; index < buttons.length; index += 1) {
        const button = buttons[index];
        const text = (button.textContent ?? "").replace(/\s+/g, " ").trim();
        if (!text || !text.includes("₽")) {
          continue;
        }

        const amountMatch = text.match(/(\d[\d\s.,]*)\s*₽/);
        const amountRaw = amountMatch?.[1] ?? null;
        const amountValue = amountRaw == null
          ? null
          : (() => {
              const normalized = amountRaw.replace(/\s+/g, "").replace(",", ".");
              const parsed = Number(normalized);
              return Number.isFinite(parsed) ? parsed : null;
            })();
        if (amountValue == null) {
          continue;
        }
        if (minAmountRub != null && amountValue < minAmountRub) {
          continue;
        }
        if (maxAmountRub != null && amountValue > maxAmountRub) {
          continue;
        }

        button.setAttribute(marker, "1");
        return {
          domIndex: index,
          amountFiat: amountRaw,
          queuedAt: Date.now(),
        };
      }

      return null;
    },
    {
      minAmountRub: session.minTakeAmountRub,
      maxAmountRub: session.maxTakeAmountRub,
    },
  );
}

async function countDomTakeCandidates(session: LiveBrowserSession) {
  return session.page.evaluate(
    ({ minAmountRub, maxAmountRub }) => {
      let count = 0;
      for (const rawButton of Array.from(document.querySelectorAll("button"))) {
        const button = rawButton as HTMLButtonElement;
        const rect = button.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) continue;

        const buttonText = (button.textContent ?? "").replace(/\s+/g, " ").trim();
        if (!/\u043e\u043f\u043b\u0430\u0442\u0438\u0442\u044c/i.test(buttonText)) continue;

        const container =
          button.closest('[role="listitem"]') ??
          button.parentElement ??
          button;
        const containerText = (container?.textContent ?? "").replace(/\s+/g, " ").trim();
        const amountMatch = containerText.match(/(\d[\d\s.,]*)\s*(?:\u20BD|RUB)/i);
        const amountRaw = amountMatch?.[1] ?? null;
        if (!amountRaw) continue;
        const normalized = amountRaw.replace(/\s+/g, "").replace(",", ".");
        const parsed = Number(normalized);
        const amountValue = Number.isFinite(parsed) ? parsed : null;
        if (amountValue == null) continue;
        if (minAmountRub != null && amountValue < minAmountRub) continue;
        if (maxAmountRub != null && amountValue > maxAmountRub) continue;
        count += 1;
      }

      return count;

      return Array.from(document.querySelectorAll("button")).filter((button) => {
        const text = (button.textContent ?? "").replace(/\s+/g, " ").trim();
        if (!text || !text.includes("₽")) return false;
        const amountMatch = text.match(/(\d[\d\s.,]*)\s*₽/);
        const amountValue = amountMatch?.[1] == null
          ? null
          : (() => {
              const normalized = amountMatch[1].replace(/\s+/g, "").replace(",", ".");
              const parsed = Number(normalized);
              return Number.isFinite(parsed) ? parsed : null;
            })();
        if (amountValue == null) return false;
        if (minAmountRub != null && amountValue < minAmountRub) return false;
        if (maxAmountRub != null && amountValue > maxAmountRub) return false;
        return true;
      }).length;
    },
    {
      minAmountRub: session.minTakeAmountRub,
      maxAmountRub: session.maxTakeAmountRub,
    },
  );
}

async function clearDomTakeCandidateMarker(session: LiveBrowserSession) {
  await session.page.evaluate(() => {
    for (const element of Array.from(document.querySelectorAll('button[data-codex-take-candidate="1"]'))) {
      element.removeAttribute("data-codex-take-candidate");
    }
  });
}

async function ensureQueuePage(
  session: LiveBrowserSession,
  options: { forceReload: boolean },
) {
  const queueUrl = `${session.baseUrl}${LIVE_QUEUE_PATH}`;
  if (options.forceReload || !session.page.url().startsWith(queueUrl)) {
    try {
      await session.page.goto(queueUrl, { waitUntil: "commit", timeout: 3000 });
    } catch (error) {
      if (error instanceof Error && /timeout/i.test(error.message)) {
        console.warn(
          `[live-session] source=${session.sourceConnectionId} state=PAGE_GOTO_TIMEOUT url=${queueUrl} message=${error.message}`,
        );
      } else {
        throw error;
      }
    }
  }
}

async function ensureQueueFilters(session: LiveBrowserSession) {
  if (!ENABLE_BROWSER_QUEUE_FILTERS) {
    session.filtersSignature = JSON.stringify({
      min: session.minTakeAmountRub ?? null,
      max: session.maxTakeAmountRub ?? null,
    });
    return;
  }

  const desiredSignature = JSON.stringify({
    min: session.minTakeAmountRub ?? null,
    max: session.maxTakeAmountRub ?? null,
  });
  if (session.filtersSignature === desiredSignature) {
    return;
  }

  const minAmountInput = session.page.locator('input[aria-label="Min amount"]').first();
  const maxAmountInput = session.page.locator('input[aria-label="Max amount"]').first();
  if ((await minAmountInput.count().catch(() => 0)) === 0) {
    return;
  }

  const desiredMin = session.minTakeAmountRub != null && session.minTakeAmountRub > 0
    ? String(session.minTakeAmountRub)
    : "";
  const desiredMax = session.maxTakeAmountRub != null && session.maxTakeAmountRub > 0
    ? String(session.maxTakeAmountRub)
    : "";
  const currentMin = await minAmountInput.inputValue().catch(() => "");
  const currentMax = await maxAmountInput.inputValue().catch(() => "");
  if (currentMin === desiredMin && currentMax === desiredMax) {
    session.filtersSignature = desiredSignature;
    return;
  }

  await minAmountInput.fill(desiredMin).catch(() => {});
  await minAmountInput.blur().catch(() => {});
  if ((await maxAmountInput.count().catch(() => 0)) > 0) {
    await maxAmountInput.fill(desiredMax).catch(() => {});
    await maxAmountInput.blur().catch(() => {});
  }
  session.queue = [];
  session.knownTakeIds.clear();
  session.filtersSignature = desiredSignature;
  await session.page.waitForTimeout(150).catch(() => {});
}

function notifyCandidateWaiters(session: LiveBrowserSession, wakeReason = "live-queue") {
  signalIngestionWake(wakeReason);
  for (const resolve of Array.from(session.candidateWaiters)) {
    try {
      resolve();
    } catch {
      // no-op
    }
  }
  session.candidateWaiters.clear();
}

async function waitForNextCandidate(session: LiveBrowserSession, timeoutMs: number) {
  if (session.queue.length > 0) {
    return;
  }

  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      session.candidateWaiters.delete(finish);
      clearTimeout(timer);
      resolve();
    };

    const timer = setTimeout(finish, timeoutMs);
    session.candidateWaiters.add(finish);
  });
}

async function requestJsonFromPage<T>(
  page: Page,
  params: {
    path: string;
    method?: "GET" | "POST";
    body?: unknown;
    refererPath?: string;
  },
  session?: LiveBrowserSession,
): Promise<{ ok: true; data: T } | { ok: false; error: CryptoBotErrorInfo }> {
  const requestPromise = page.evaluate(
    async ({ path, method, body, refererPath }) => {
      const headers: Record<string, string> = {
        accept: "application/json, text/plain, */*",
      };
      const serializedBody = body == null ? undefined : JSON.stringify(body);
      if (serializedBody) {
        headers["content-type"] = "application/json";
      }
      if (refererPath) {
        headers.referer = `${location.origin}${refererPath}`;
      }

      const resp = await fetch(path, {
        method,
        headers,
        body: serializedBody,
        cache: "no-store",
        credentials: "include",
      });
      const text = await resp.text();

      return {
        ok: resp.ok,
        status: resp.status,
        text,
      };
    },
    {
      path: params.path,
      method: params.method ?? "GET",
      body: params.body ?? null,
      refererPath: params.refererPath ?? null,
    },
  );

  if (session) {
    session.pendingBrowserRequests.add(requestPromise);
  }

  try {
    const response = await requestPromise;

    let payload: unknown = null;
    if (response.text) {
      try {
        payload = JSON.parse(response.text);
      } catch {
        if (!response.ok) {
          return {
            ok: false,
            error: classifyHttpError(response.status, response.text.slice(0, 200) || "Unexpected response"),
          };
        }

        return {
          ok: false,
          error: {
            kind: "MALFORMED_RESPONSE",
            httpStatus: response.status,
            message: "Remote service returned non-JSON response",
          },
        };
      }
    }

    if (!response.ok) {
      const message =
        extractPayloadMessage(payload) ||
        (typeof response.text === "string" && response.text.trim()
          ? response.text.trim().slice(0, 200)
          : "Request failed");
      return {
        ok: false,
        error: classifyHttpError(response.status, message),
      };
    }

    return { ok: true, data: payload as T };
  } catch (error) {
    const err = error instanceof Error ? error : null;
    const message = err?.message ?? "Live browser fetch failed";
    const isContextDestroyed =
      /__name is not defined|execution context was destroyed|execution context was invalidated|cannot find context|target closed|page closed/i.test(message);

    if (isContextDestroyed) {
      console.warn(
        `[live-browser] source=${session?.sourceConnectionId ?? "unknown"} state=CONTEXT_DESTROYED path=${params.path} message=${message}`,
      );
      return {
        ok: false,
        error: {
          kind: "CONTEXT_DESTROYED",
          message,
        },
      };
    }

    return {
      ok: false,
      error: {
        kind: "NETWORK_ERROR",
        message,
      },
    };
  } finally {
    if (session) {
      session.pendingBrowserRequests.delete(requestPromise);
    }
  }
}

async function refreshSessionAccessToken(
  session: LiveBrowserSession,
  options?: { force?: boolean },
) {
  const existing = normalizeAccessTokenValue(session.accessToken);
  if (existing && !options?.force) {
    session.accessToken = existing;
    return existing;
  }

  const extracted = await extractAccessTokenFromBrowser(session);
  if (extracted) {
    session.accessToken = extracted;
    return extracted;
  }

  return existing || "";
}

async function extractAccessTokenFromBrowser(session: LiveBrowserSession) {
  const cdp = session.cdpSession ?? (await session.context.newCDPSession(session.page));
  if (!session.cdpSession) {
    session.cdpSession = cdp;
    await cdp.send("Network.enable").catch(() => {});
  }

  const result = await cdp
    .send("Network.getCookies", {
      urls: [`${session.baseUrl}/internal/v1/p2c/accounts`, `${session.baseUrl}${LIVE_QUEUE_PATH}`],
    })
    .catch(() => null);
  const tokenCookie = result?.cookies?.find(
    (cookie: { name?: string; value?: string }) =>
      cookie?.name === "access_token" &&
      typeof cookie.value === "string" &&
      cookie.value.trim().length > 0,
  );

  return tokenCookie ? normalizeAccessTokenValue(tokenCookie.value) : "";
}

async function makeDirectHttpTake(
  session: LiveBrowserSession,
  takeRequestId: string,
): Promise<{ ok: boolean; data?: Record<string, unknown>; error?: CryptoBotErrorInfo }> {
  const url = `${session.baseUrl}/internal/v1/p2c/payments/take/${encodeURIComponent(takeRequestId)}`;
  const referer = `${session.baseUrl}${LIVE_QUEUE_PATH}`;

  try {
    const resp = await fetch(url, {
      method: "POST",
      headers: {
        accept: "application/json, text/plain, */*",
        "accept-language": "ru-RU,ru;q=0.9,en;q=0.8",
        "content-type": "application/json",
        "x-requested-with": "xmlhttprequest",
        origin: session.baseUrl,
        referer,
        authorization: `Bearer ${session.accessToken}`,
      },
      credentials: "include",
    });

    const text = await resp.text();

    if (!resp.ok) {
      if (resp.status === 400 || resp.status === 409) {
        return {
          ok: false,
          error: {
            kind: "ALREADY_HANDLED",
            httpStatus: resp.status,
            message: text.slice(0, 200),
          },
        };
      }

      if (resp.status === 429) {
        return {
          ok: false,
          error: {
            kind: "RATE_LIMITED",
            httpStatus: resp.status,
            message: "Too many requests",
          },
        };
      }

      return {
        ok: false,
        error: {
          kind: "HTTP_ERROR",
          httpStatus: resp.status,
          message: text.slice(0, 200),
        },
      };
    }

    try {
      const data = JSON.parse(text);
      return { ok: true, data };
    } catch {
      return {
        ok: false,
        error: {
          kind: "MALFORMED_RESPONSE",
          message: "Failed to parse response",
        },
      };
    }
  } catch (err) {
    return {
      ok: false,
      error: {
        kind: "NETWORK_ERROR",
        message: err instanceof Error ? err.message : "Direct HTTP take failed",
      },
    };
  }
}

async function isCooldownVisible(page: Page) {
  const heading = page.getByText(/Долгая оплата/i).first();
  if (await heading.count() === 0) return false;
  return heading.isVisible().catch(() => false);
}

function parseSocketFrame(rawFrame: string): [string, unknown] | null {
  if (!rawFrame.startsWith(SOCKET_EVENT_PREFIX)) {
    return null;
  }

  try {
    const parsed = JSON.parse(rawFrame.slice(SOCKET_EVENT_PREFIX.length));
    if (!Array.isArray(parsed) || typeof parsed[0] !== "string") {
      return null;
    }
    return [parsed[0], parsed[1]];
  } catch {
    return null;
  }
}

export function toPendingTakeCandidate(
  value: unknown,
  options?: { queuedAt?: number },
): PendingTakeCandidate | null {
  if (!value || typeof value !== "object") {
    return null;
  }

  const record = value as Record<string, unknown>;
  const takeRequestId = typeof record.id === "string" ? record.id : null;
  if (!takeRequestId) {
    return null;
  }

  return {
    takeRequestId,
    provider: typeof record.provider === "string" ? record.provider : null,
    brandName: typeof record.brand_name === "string" ? record.brand_name : null,
    amountFiat: record.amount_fiat == null ? null : String(record.amount_fiat),
    payload: typeof record.payload === "string" ? record.payload : null,
    url: typeof record.url === "string" ? record.url : null,
    queuedAt: options?.queuedAt ?? Date.now(),
  };
}

export function resolveTakenExternalOrderId(
  payload: unknown,
  candidate?: Pick<PendingTakeCandidate, "url"> | null,
) {
  return extractTakeResponseOrderId(payload) ?? extractExternalOrderIdFromUrl(candidate?.url);
}

function extractTakeResponseOrderId(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const record = payload as Record<string, unknown>;
  const data = record.data as Record<string, unknown> | undefined;
  const order = record.order as Record<string, unknown> | undefined;
  const orderNested = order?.order as Record<string, unknown> | undefined;
  const result = record.result as Record<string, unknown> | undefined;

  const candidates = [
    record.id,
    data?.id,
    order?.id,
    orderNested?.id,
    result?.id,
    (data?.order as Record<string, unknown> | undefined)?.id,
  ];

  for (const candidate of candidates) {
    if (typeof candidate === "number" && Number.isFinite(candidate)) {
      return String(candidate);
    }
    if (typeof candidate === "string" && /^\d+$/.test(candidate)) {
      return candidate;
    }
  }

  return null;
}

function extractExternalOrderIdFromUrl(url: string | null | undefined) {
  if (!url) return null;
  const match = url.match(/\/p2c\/orders\/(\d+)/);
  return match?.[1] ?? null;
}

function getBaseUrl(config: CryptoBotConnectionConfig) {
  const raw = config.apiBaseUrl?.trim() || process.env.CRYPTOBOT_BASE_URL || "https://app.send.tg";
  return new URL(raw).origin;
}

function getBrowserDebugUrl(config: CryptoBotConnectionConfig) {
  const raw = config.browserDebugUrl?.trim() || process.env.LIVE_BROWSER_CDP_URL || "";
  return raw.length > 0 ? raw : null;
}

function toWebSocketOrigin(baseUrl: string) {
  return baseUrl.replace(/^http:/i, "ws:").replace(/^https:/i, "wss:");
}

function getTimeoutMs(config: CryptoBotConnectionConfig) {
  const raw = Number(config.timeoutMs ?? 8_000);
  if (!Number.isFinite(raw) || raw < 2_000) return 8_000;
  return Math.min(Math.floor(raw), 30_000);
}

function getMinTakeAmountRub(config: CryptoBotConnectionConfig) {
  const raw = Number(config.minTakeAmountRub ?? 0);
  if (!Number.isFinite(raw) || raw <= 0) return null;
  return Math.max(0, Math.floor(raw));
}

function getMaxTakeAmountRub(config: CryptoBotConnectionConfig) {
  const raw = Number(config.maxTakeAmountRub ?? 0);
  if (!Number.isFinite(raw) || raw <= 0) return null;
  return Math.max(0, Math.floor(raw));
}

function passesAmountRange(session: LiveBrowserSession, candidate: PendingTakeCandidate) {
  return passesAmountBounds(candidate, session.minTakeAmountRub, session.maxTakeAmountRub);
}

function passesAmountBounds(
  candidate: PendingTakeCandidate,
  minTakeAmountRub: number | null,
  maxTakeAmountRub: number | null,
) {
  const amount = Number(candidate.amountFiat ?? "");
  if (!Number.isFinite(amount)) {
    return true;
  }
  if (minTakeAmountRub != null && amount < minTakeAmountRub) {
    return false;
  }
  if (maxTakeAmountRub != null && amount > maxTakeAmountRub) {
    return false;
  }
  return true;
}

function classifyHttpError(status: number, message: string): CryptoBotErrorInfo {
  if (status === 401) {
    return { kind: "UNAUTHORIZED", httpStatus: 401, requiresTokenRefresh: true, message };
  }
  if (status === 403 || status === 429) {
    return { kind: "RATE_LIMITED", httpStatus: status, message };
  }
  if (status >= 500) {
    return { kind: "SERVER_ERROR", httpStatus: status, message };
  }
  return { kind: "UNKNOWN", httpStatus: status, message };
}

function extractPayloadMessage(payload: unknown) {
  if (!payload || typeof payload !== "object") return null;
  const record = payload as Record<string, unknown>;
  const candidates = [record.message, record.error, record.detail];
  const match = candidates.find((value) => typeof value === "string" && value.trim().length > 0);
  return typeof match === "string" ? match : null;
}

function pickQueuePage(context: BrowserContext, queueUrl: string) {
  return (
    context.pages().find((page) => page.url().startsWith(queueUrl)) ??
    context.pages().find((page) => page.url().startsWith("https://app.send.tg/p2c/orders")) ??
    null
  );
}

const liveBrowserOps = {
  attemptLiveBrowserTake,
  requestLiveBrowserJson,
  closeLiveBrowserSession,
};

export default liveBrowserOps;
