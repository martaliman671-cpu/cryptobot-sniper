"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { StatusBadge, cn, type Tone } from "@/components/ui/app-shell";

const PAYABLE_STATUSES = ["NEW", "CLAIMED"];
const PAID_STATUSES = ["PAID", "SUCCESS"];
const QR_QUEUE_STATUSES = ["NEW", "CLAIMED", "PAID", "SUCCESS"];

export function isPayableOrder(status: string): boolean {
  return PAYABLE_STATUSES.includes(status);
}

export function isPaidOrder(status: string): boolean {
  return PAID_STATUSES.includes(status);
}

export function isQrQueueOrder(status: string): boolean {
  return QR_QUEUE_STATUSES.includes(status);
}

export function getOrderPaymentLabel(status: string): string {
  switch (status) {
    case "NEW":
    case "CLAIMED":
      return "Не оплачена";
    case "PAID":
    case "SUCCESS":
      return "Оплачена";
    case "FAILED":
      return "Ошибка";
    case "CANCELED":
      return "Отменена";
    case "DISPUTED":
      return "Спор";
    case "BANK_ERROR":
      return "Ошибка банка";
    default:
      return status;
  }
}

export function getOrderPaymentTone(status: string): Tone {
  switch (status) {
    case "PAID":
    case "SUCCESS":
      return "success";
    case "FAILED":
    case "BANK_ERROR":
      return "danger";
    case "CANCELED":
    case "DISPUTED":
      return "warning";
    default:
      return "danger";
  }
}

export function getOrderCardClassName(status: string): string {
  if (isPaidOrder(status)) {
    return "border-emerald-300 bg-emerald-50/80";
  }

  if (isPayableOrder(status)) {
    return "border-rose-300 bg-rose-50/80";
  }

  if (["FAILED", "BANK_ERROR"].includes(status)) {
    return "border-rose-200 bg-rose-50/60";
  }

  return "border-amber-200 bg-amber-50/70";
}

export function getQrLabel(status: string): string {
  switch (status) {
    case "READY":
      return "QR готов";
    case "INVALID":
      return "QR некорректен";
    default:
      return "QR отсутствует";
  }
}

export function getQrTone(status: string): Tone {
  switch (status) {
    case "READY":
      return "success";
    case "INVALID":
      return "warning";
    default:
      return "neutral";
  }
}

export function getRemoteConfirmLabel(status: string | null | undefined): string {
  switch (status) {
    case "CONFIRMED":
      return "Подтверждено в CryptoBot";
    case "PENDING":
      return "Ждем подтверждения от CryptoBot";
    case "FAILED":
      return "CryptoBot не подтвердил оплату";
    case "ERROR":
      return "Ошибка при отправке подтверждения";
    default:
      return "Подтверждение еще не отправлено";
  }
}

export function getRemoteConfirmTone(status: string | null | undefined): Tone {
  switch (status) {
    case "CONFIRMED":
      return "success";
    case "PENDING":
      return "info";
    case "FAILED":
    case "ERROR":
      return "warning";
    default:
      return "neutral";
  }
}

export function OrderPaymentBadge({ status }: { status: string }) {
  return (
    <StatusBadge tone={getOrderPaymentTone(status)}>
      {getOrderPaymentLabel(status)}
    </StatusBadge>
  );
}

export function OrderQrPreview({
  qrData,
  qrStatus,
  compact = false,
  concealed = false,
}: {
  qrData: string | null | undefined;
  qrStatus: string;
  compact?: boolean;
  concealed?: boolean;
}) {
  const [qrImage, setQrImage] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;

    async function generateQr() {
      if (!qrData || concealed) {
        setQrImage(null);
        return;
      }

      try {
        const image = await QRCode.toDataURL(qrData, {
          margin: 1,
          width: compact ? 160 : 240,
          color: {
            dark: "#0f172a",
            light: "#ffffff",
          },
        });
        if (isMounted) setQrImage(image);
      } catch {
        if (isMounted) setQrImage(null);
      }
    }

    generateQr();

    return () => {
      isMounted = false;
    };
  }, [compact, concealed, qrData]);

  return (
    <div
      className={cn(
        "rounded-[22px] border border-white/80 bg-white/85 p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.8)]",
        compact ? "space-y-2" : "space-y-3",
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">
          QR для оплаты
        </div>
        <StatusBadge tone={getQrTone(qrStatus)} size="sm">
          {getQrLabel(qrStatus)}
        </StatusBadge>
      </div>

      <div className={cn(
        "flex items-center justify-center rounded-[18px] border border-slate-200 bg-white",
        compact ? "min-h-[144px]" : "min-h-[240px]",
      )}>
        {concealed ? (
          <div className="flex flex-col items-center justify-center gap-3 px-4 text-center">
            <div
              className={cn(
                "rounded-2xl border border-slate-200 bg-slate-100/90 blur-sm",
                compact ? "h-28 w-28" : "h-44 w-44",
              )}
            />
            <div className="text-sm leading-6 text-slate-500">
              QR скрыт после оплаты.
              <br />
              Откройте заявку, чтобы посмотреть его снова.
            </div>
          </div>
        ) : qrImage ? (
          <Image
            src={qrImage}
            alt="QR для оплаты"
            width={compact ? 144 : 224}
            height={compact ? 144 : 224}
            unoptimized
            className={cn(compact ? "h-36 w-36" : "h-56 w-56", "rounded-xl object-contain")}
          />
        ) : (
          <div className="px-4 text-center text-sm leading-6 text-slate-500">
            {qrData ? "Не удалось отрисовать QR. Откройте заявку, чтобы использовать сырые данные." : "QR еще не получен от CryptoBot."}
          </div>
        )}
      </div>

      {qrData && !concealed ? (
        <div className="rounded-[16px] bg-slate-50 px-3 py-2 font-mono text-[11px] leading-5 text-slate-500">
          {truncateQrData(qrData, compact ? 96 : 220)}
        </div>
      ) : null}
    </div>
  );
}

function truncateQrData(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, maxLength)}...`;
}
