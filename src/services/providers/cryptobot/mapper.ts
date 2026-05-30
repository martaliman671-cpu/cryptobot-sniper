import type {
  CryptoBotRemoteOrder,
  NormalizedOrder,
} from "./types";

export function normalizeRemoteOrder(remote: CryptoBotRemoteOrder): NormalizedOrder {
  const id = String(remote.id ?? remote["order_id"] ?? `unknown-${Date.now()}`);
  const amount = toAmount(remote["amount_fiat"] ?? remote["fiat_amount"] ?? remote["in_amount"] ?? remote.amount);
  const currency = String(remote["fiat"] ?? remote.currency ?? remote["fiat_currency"] ?? remote["in_asset"] ?? "RUB");
  const createdIso =
    (remote["processing_at"] as string | undefined) ??
    (remote.created_at as string | undefined) ??
    (remote["createdAt"] as string | undefined);
  const status = String(remote.status ?? "").toLowerCase();

  return {
    externalOrderId: id,
    merchantTitle:
      (remote["brand_name"] as string | undefined) ??
      (remote["merchant_title"] as string | undefined) ??
      undefined,
    fiatAmount: amount,
    fiatCurrency: currency,
    cryptoAmount: null,
    cryptoCurrency:
      (remote["asset"] as string | undefined) ??
      (remote["out_asset"] as string | undefined) ??
      (remote["crypto_currency"] as string | undefined) ??
      null,
    sourceCreatedAt: createdIso ? new Date(createdIso) : null,
    eventType: mapRemoteStatusToEvent(status),
    raw: remote,
  };
}

export function extractQrData(details: CryptoBotRemoteOrder): string | null {
  const qr =
    (details["url"] as string | undefined) ??
    (details["qr_payload"] as string | undefined) ??
    (details["qr"] as string | undefined) ??
    (details["pay_url"] as string | undefined) ??
    (details["payload"] as string | undefined);

  return qr ?? null;
}

function toAmount(value: unknown): number {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : 0;
  }

  if (typeof value === "string") {
    const normalized = value.replace(",", ".").trim();
    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  return 0;
}

function mapRemoteStatusToEvent(status: string): NormalizedOrder["eventType"] {
  switch (status) {
    case "completed":
      return "SUCCESS";
    case "canceled":
      return "CANCELED";
    case "disputed":
      return "DISPUTE";
    case "processing":
    default:
      return "NEW_ORDER";
  }
}
