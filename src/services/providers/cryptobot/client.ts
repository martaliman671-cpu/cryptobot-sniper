import type {
  CryptoBotConfirmPaymentParams,
  CryptoBotConnectionConfig,
  CryptoBotErrorInfo,
  CryptoBotFetchOrderDetailsParams,
  CryptoBotFetchRecentOrdersParams,
  CryptoBotFetchRecentOrdersResult,
  CryptoBotRemoteOrder,
} from "./types";
import { requestLiveBrowserJson } from "./live-browser";

const DEFAULT_MOCK_ORDER_INTERVAL_MS = 15_000;
const DEFAULT_LIVE_BASE_URL = process.env.CRYPTOBOT_BASE_URL ?? "https://app.send.tg";

function getMockOrderIntervalMs() {
  const raw = Number(process.env.MOCK_ORDER_INTERVAL_MS ?? DEFAULT_MOCK_ORDER_INTERVAL_MS);
  if (!Number.isFinite(raw) || raw < 2_000) {
    return DEFAULT_MOCK_ORDER_INTERVAL_MS;
  }
  return Math.floor(raw);
}

function getRuntimeMode(config: CryptoBotConnectionConfig) {
  return config.runtimeMode ?? "MOCK";
}

function getBaseUrl(config: CryptoBotConnectionConfig) {
  const raw = config.apiBaseUrl?.trim() || DEFAULT_LIVE_BASE_URL;
  try {
    return new URL(raw).origin;
  } catch {
    return DEFAULT_LIVE_BASE_URL;
  }
}

function buildMockOrder(bucket: number): CryptoBotRemoteOrder {
  const amount = [1000, 1499, 2300, 575][bucket % 4] ?? 1000;
  const merchant = ["Mock CryptoBot", "Тестовый магазин", "Demo QR", "Mock SBP"][bucket % 4] ?? "Mock CryptoBot";

  return {
    id: `mock-${bucket}`,
    amount_fiat: String(amount),
    fiat: "RUB",
    brand_name: merchant,
    status: "processing",
    processing_at: new Date(bucket * getMockOrderIntervalMs()).toISOString(),
  };
}

function classifyError(error: unknown): CryptoBotErrorInfo {
  const err = error as { name?: string; status?: number; message?: string };
  const status = typeof err?.status === "number" ? err.status : undefined;

  if (err?.name === "AbortError") {
    return { kind: "TIMEOUT", message: "Request timed out" };
  }
  if (status === 401) {
    return { kind: "UNAUTHORIZED", httpStatus: 401, requiresTokenRefresh: true, message: "Unauthorized" };
  }
  if (status === 403 || status === 429) {
    return { kind: "RATE_LIMITED", httpStatus: status, message: err.message ?? "Rate limited" };
  }
  if (status && status >= 500) {
    return { kind: "SERVER_ERROR", httpStatus: status, message: err.message ?? "Remote server error" };
  }

  return { kind: "NETWORK_ERROR", httpStatus: status, message: String(err?.message ?? "Network error") };
}

export function shouldUseLiveBrowserTransport(config: CryptoBotConnectionConfig) {
  return (
    getRuntimeMode(config) === "LIVE_BROWSER_TOKEN" &&
    typeof config.sourceConnectionId === "string" &&
    config.sourceConnectionId.trim().length > 0
  );
}

async function requestLiveJson<T>(
  config: CryptoBotConnectionConfig,
  path: string,
  init?: {
    method?: "GET" | "POST";
    body?: unknown;
    refererPath?: string;
  },
): Promise<{ ok: true; data: T } | { ok: false; error: CryptoBotErrorInfo }> {
  if (shouldUseLiveBrowserTransport(config)) {
    return requestLiveBrowserJson<T>({
      sourceConnectionId: config.sourceConnectionId!.trim(),
      connection: config,
      path,
      method: init?.method,
      body: init?.body,
      refererPath: init?.refererPath,
    });
  }

  return {
    ok: false,
    error: {
      kind: "UNKNOWN",
      message: `Live browser-context request requires sourceConnectionId for ${getBaseUrl(config)}${path}`,
    },
  };
}

function normalizeLiveListPayload(
  response:
    | { ok: true; data: { data?: unknown[]; cursor?: string | null } }
    | { ok: false; error: CryptoBotErrorInfo },
): { ok: true; data: { data: unknown[]; cursor?: string | null } } | { ok: false; error: CryptoBotErrorInfo } {
  if (!response.ok) {
    return response;
  }

  if (!Array.isArray(response.data?.data)) {
    return {
      ok: false as const,
      error: { kind: "MALFORMED_RESPONSE", message: "Expected payments list in response.data" },
    };
  }

  return {
    ok: true as const,
    data: {
      data: response.data.data,
      cursor: response.data.cursor ?? null,
    },
  };
}

export async function rawTestConnection(
  params: CryptoBotConnectionConfig,
): Promise<{ ok: true } | { ok: false; error: CryptoBotErrorInfo }> {
  if (getRuntimeMode(params) === "MOCK") {
    if (!params.accessToken || params.accessToken.length < 20) {
      return {
        ok: false,
        error: { kind: "UNAUTHORIZED", httpStatus: 401, requiresTokenRefresh: true, message: "Invalid token shape" },
      };
    }
    return { ok: true };
  }

  const response = await requestLiveJson<{ data?: unknown[] }>(
    params,
    "/internal/v1/p2c/payments?size=1",
  );

  const normalized = normalizeLiveListPayload(response);
  if (!normalized.ok) return normalized;

  return { ok: true };
}

export async function rawFetchRecentOrders(
  params: CryptoBotFetchRecentOrdersParams,
): Promise<{ ok: true; data: CryptoBotFetchRecentOrdersResult } | { ok: false; error: CryptoBotErrorInfo }> {
  if (getRuntimeMode(params) === "MOCK") {
    try {
      const intervalMs = getMockOrderIntervalMs();
      const bucket = Math.floor(Date.now() / intervalMs);
      const lastBucket = params.cursor ? Number(params.cursor) : Number.NaN;
      const orders = Number.isFinite(lastBucket) && lastBucket >= bucket ? [] : [buildMockOrder(bucket)];

      return {
        ok: true,
        data: {
          orders,
          nextCursor: String(bucket),
        },
      };
    } catch (error) {
      return { ok: false, error: classifyError(error) };
    }
  }

  const size = Math.max(1, Math.min(params.limit, 40));
  const response = await requestLiveJson<{
    data?: CryptoBotRemoteOrder[];
    cursor?: string | null;
  }>(params, `/internal/v1/p2c/payments?size=${size}`);

  const normalized = normalizeLiveListPayload(response);
  if (!normalized.ok) return normalized;

  const orders = normalized.data.data.filter(
    (order): order is CryptoBotRemoteOrder =>
      Boolean(order) &&
      typeof order === "object" &&
      String((order as CryptoBotRemoteOrder).status ?? "").toLowerCase() === "processing",
  );

  return {
    ok: true,
    data: {
      orders,
      nextCursor: normalized.data.cursor ?? null,
    },
  };
}

export async function rawFetchOrderDetails(
  params: CryptoBotFetchOrderDetailsParams,
): Promise<{ ok: true; data: CryptoBotRemoteOrder } | { ok: false; error: CryptoBotErrorInfo }> {
  if (getRuntimeMode(params) === "MOCK") {
    return {
      ok: true,
      data: {
        id: params.externalOrderId,
        qr_payload: `mock-qr-${params.externalOrderId}`,
      },
    };
  }

  const response = await requestLiveJson<{ data?: CryptoBotRemoteOrder }>(
    params,
    `/internal/v1/p2c/payments/${encodeURIComponent(params.externalOrderId)}`,
    {
      refererPath: `/p2c/orders/${encodeURIComponent(params.externalOrderId)}?back=orders`,
    },
  );

  if (!response.ok) return response;
  if (!response.data?.data || typeof response.data.data !== "object") {
    return {
      ok: false,
      error: { kind: "MALFORMED_RESPONSE", message: "Expected payment details object in response.data" },
    };
  }

  return { ok: true, data: response.data.data };
}

export async function rawConfirmPayment(
  params: CryptoBotConfirmPaymentParams,
): Promise<{ ok: true } | { ok: false; error: CryptoBotErrorInfo }> {
  if (getRuntimeMode(params) === "MOCK") {
    console.log("CryptoBot confirmPayment placeholder for", params.externalOrderId);
    return { ok: true };
  }

  if (!params.confirmMethodId) {
    return {
      ok: false,
      error: { kind: "UNKNOWN", message: "confirmMethodId is required for live confirmations" },
    };
  }

  const response = await requestLiveJson<Record<string, unknown>>(
    params,
    `/internal/v1/p2c/payments/${encodeURIComponent(params.externalOrderId)}/complete`,
    {
      method: "POST",
      body: { method: params.confirmMethodId },
      refererPath: `/p2c/orders/${encodeURIComponent(params.externalOrderId)}?back=orders`,
    },
  );

  if (!response.ok) return response;
  return { ok: true };
}
