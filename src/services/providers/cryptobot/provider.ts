import {
  rawConfirmPayment,
  rawFetchOrderDetails,
  rawFetchRecentOrders,
  rawTestConnection,
} from "./client";
import {
  extractQrData,
  normalizeRemoteOrder,
} from "./mapper";
import type {
  CryptoBotConnectionConfig,
  CryptoBotConfirmPaymentParams,
  CryptoBotErrorInfo,
  CryptoBotFetchOrderDetailsParams,
  CryptoBotFetchRecentOrdersParams,
  CryptoBotFetchRecentOrdersResult,
  NormalizedOrder,
} from "./types";

export async function testConnection(params: CryptoBotConnectionConfig) {
  return rawTestConnection(params);
}

export async function fetchRecentOrders(
  params: CryptoBotFetchRecentOrdersParams,
): Promise<
  | { ok: true; data: { orders: NormalizedOrder[]; nextCursor?: string | null } }
  | { ok: false; error: CryptoBotErrorInfo }
> {
  const res = await rawFetchRecentOrders(params);
  if (!res.ok) return res;
  const data: CryptoBotFetchRecentOrdersResult = res.data;
  const orders = data.orders.map(normalizeRemoteOrder);
  return { ok: true, data: { orders, nextCursor: data.nextCursor ?? null } };
}

export async function fetchOrderDetails(
  params: CryptoBotFetchOrderDetailsParams,
): Promise<
  | { ok: true; data: { details: any; qrData: string | null } }
  | { ok: false; error: CryptoBotErrorInfo }
> {
  const res = await rawFetchOrderDetails(params);
  if (!res.ok) return res;
  const qrData = extractQrData(res.data);
  return { ok: true, data: { details: res.data, qrData } };
}

export async function confirmPayment(
  params: CryptoBotConfirmPaymentParams,
): Promise<{ ok: true } | { ok: false; error: CryptoBotErrorInfo }> {
  // В первой версии это просто прокси к rawConfirmPayment.
  // Если у CryptoBot нет write-эндпоинта, provider может вернуть ok: false, error.kind="UNKNOWN".
  return rawConfirmPayment(params);
}

