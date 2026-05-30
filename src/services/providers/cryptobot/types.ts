export type CryptoBotRemoteOrder = Record<string, unknown>;

export type CryptoBotRuntimeMode = "MOCK" | "LIVE_BROWSER_TOKEN";

export interface CryptoBotConnectionConfig {
  accessToken: string;
  sourceConnectionId?: string | null;
  runtimeMode?: CryptoBotRuntimeMode;
  apiBaseUrl?: string | null;
  browserDebugUrl?: string | null;
  timeoutMs?: number | null;
  confirmMethodId?: string | null;
  minTakeAmountRub?: number | null;
  maxTakeAmountRub?: number | null;
}

export interface CryptoBotFetchRecentOrdersParams extends CryptoBotConnectionConfig {
  cursor?: string | null;
  limit: number;
}

export interface CryptoBotFetchRecentOrdersResult {
  orders: CryptoBotRemoteOrder[];
  nextCursor?: string | null;
}

export interface CryptoBotFetchOrderDetailsParams extends CryptoBotConnectionConfig {
  externalOrderId: string;
}

export interface CryptoBotConfirmPaymentParams extends CryptoBotConnectionConfig {
  externalOrderId: string;
}

export type CryptoBotErrorKind =
  | "UNAUTHORIZED"
  | "RATE_LIMITED"
  | "SERVER_ERROR"
  | "HTTP_ERROR"
  | "ALREADY_HANDLED"
  | "NETWORK_ERROR"
  | "TIMEOUT"
  | "MALFORMED_RESPONSE"
  | "CONTEXT_DESTROYED"
  | "UNKNOWN";

export interface CryptoBotErrorInfo {
  kind: CryptoBotErrorKind;
  httpStatus?: number;
  message?: string;
  requiresTokenRefresh?: boolean;
  rateLimitedUntilMs?: number;
}

export interface NormalizedOrder {
  externalOrderId: string;
  merchantTitle?: string | null;
  fiatAmount: number;
  fiatCurrency: string;
  cryptoAmount?: number | null;
  cryptoCurrency?: string | null;
  sourceCreatedAt?: Date | null;
  eventType: "NEW_ORDER" | "UPDATED" | "PAID" | "SUCCESS" | "FAILED" | "CANCELED" | "DISPUTE";
  raw: CryptoBotRemoteOrder;
}

