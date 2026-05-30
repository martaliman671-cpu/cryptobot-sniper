"use client";

import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useLoopingAlertSound } from "@/hooks/useLoopingAlertSound";
import { PageHeader, SectionCard, StatCard, StatusBadge, getErrorText } from "@/components/ui/app-shell";
import { formatDateTime, formatMoney, formatShortId } from "@/lib/formatting";
import {
  OrderPaymentBadge,
  OrderQrPreview,
  getOrderCardClassName,
  getOrderPaymentLabel,
  getRemoteConfirmLabel,
  getRemoteConfirmTone,
  isPaidOrder,
  isPayableOrder,
} from "@/components/orders/order-ui";

type OrderDetail = {
  id: string;
  amount: number;
  currency: string;
  status: string;
  qrStatus: string;
  qrData: string | null;
  comment: string | null;
  createdAt: string;
  claimedAt: string | null;
  processedAt: string | null;
  penaltyRisk: string | null;
  remoteConfirmStatus: string | null;
  remoteConfirmError: string | null;
  sourceConnection?: { title: string | null } | null;
  operator?: { name: string | null; email: string | null } | null;
  incomingOrder?: {
    externalOrderId: string;
    merchantTitle: string | null;
    fiatAmount: number;
    fiatCurrency: string;
    eventType: string;
    sourceCreatedAt: string | null;
  } | null;
};

function useOrder(id: string) {
  return useQuery<OrderDetail>({
    queryKey: ["caught-order", id],
    queryFn: async () => {
      const response = await fetch(`/api/caught-orders/${id}`);
      if (!response.ok) throw new Error("Не удалось загрузить заявку");
      return (await response.json()) as OrderDetail;
    },
  });
}

export function OrderDetailPage({ id }: { id: string }) {
  const queryClient = useQueryClient();
  const [comment, setComment] = useState("");
  const markPaidLockRef = useRef(false);
  const [isSubmittingPaid, setIsSubmittingPaid] = useState(false);
  const { data: order, isLoading } = useOrder(id);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["caught-order", id] });
    queryClient.invalidateQueries({ queryKey: ["caught-orders"] });
  };

  const markPaid = useMutation({
    mutationFn: async () => {
      const response = await fetch(`/api/caught-orders/${id}/mark-paid`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ comment }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error || "Не удалось отправить подтверждение оплаты");
      return payload;
    },
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: ["caught-order", id] });
      const previousOrder = queryClient.getQueryData<OrderDetail>(["caught-order", id]);
      queryClient.setQueryData<OrderDetail>(
        ["caught-order", id],
        (current) =>
          current
            ? {
                ...current,
                status: "PAID",
                processedAt: new Date().toISOString(),
                remoteConfirmStatus: "PENDING",
                remoteConfirmError: null,
              }
            : current,
      );
      return { previousOrder };
    },
    onSuccess: invalidate,
    onError: (_error, _variables, context) => {
      if (context?.previousOrder) {
        queryClient.setQueryData(["caught-order", id], context.previousOrder);
      }
    },
    onSettled: () => {
      markPaidLockRef.current = false;
      setIsSubmittingPaid(false);
      invalidate();
    },
  });

  const actionError = markPaid.isError ? markPaid.error : null;
  const hasActiveQrAlert =
    isPayableOrder(order?.status ?? "") &&
    order?.qrStatus === "READY" &&
    Boolean(order?.qrData) &&
    !isSubmittingPaid;

  useLoopingAlertSound(hasActiveQrAlert);

  if (isLoading) {
    return (
      <div className="space-y-6 page-enter">
        <PageHeader
          eyebrow="Карточка заявки"
          title="Загружаем заявку"
          description="Подтягиваем QR и данные заказа для оплаты."
        />
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="app-card h-32 animate-pulse bg-white/60" />
          ))}
        </div>
      </div>
    );
  }

  if (!order) {
    return (
      <SectionCard title="Заявка не найдена" description="Возможно, она уже удалена или у вас нет к ней доступа.">
        <Link href="/orders" className="app-button-secondary">
          Вернуться к очереди
        </Link>
      </SectionCard>
    );
  }

  const payable = isPayableOrder(order.status);
  const paid = isPaidOrder(order.status);

  function handleMarkPaid() {
    if (markPaidLockRef.current) return;
    markPaidLockRef.current = true;
    setIsSubmittingPaid(true);
    markPaid.mutate();
  }

  return (
    <div className="space-y-6 page-enter">
      <PageHeader
        eyebrow="Карточка оплаты"
        title={`Заявка ${formatShortId(order.id)}`}
        description="Если заявка пришла от парсера, ее нужно оплатить. QR показан прямо на экране, а кнопка 'Оплатил' отправляет подтверждение обратно в CryptoBot."
        actions={
          <>
            <OrderPaymentBadge status={order.status} />
            <Link href="/orders" className="app-button-secondary">
              Назад к очереди
            </Link>
          </>
        }
      />

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Сумма" value={formatMoney(order.amount, order.currency)} hint="Сумма, которую нужно оплатить" tone="brand" />
        <StatCard label="Статус" value={getOrderPaymentLabel(order.status)} hint={paid ? "Карточка уже зеленая" : "Карточка должна стать зеленой после оплаты"} tone={paid ? "success" : "danger"} />
        <StatCard label="Создана" value={formatDateTime(order.createdAt)} hint={order.sourceConnection?.title || "Источник не указан"} tone="neutral" />
        <StatCard label="Подтверждение" value={getRemoteConfirmLabel(order.remoteConfirmStatus)} hint={order.remoteConfirmError || "Статус обмена с CryptoBot"} tone={getRemoteConfirmTone(order.remoteConfirmStatus)} />
      </div>

      {actionError ? (
        <div className="rounded-[22px] border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {getErrorText(actionError)}
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[1.1fr_0.9fr]">
        <SectionCard
          title="QR для оплаты"
          description="Сканируйте код прямо отсюда. Если вместо изображения текст, значит парсер еще не подтянул QR-данные из CryptoBot."
          className={`border-2 ${getOrderCardClassName(order.status)}`}
        >
          <div className="space-y-4">
            <OrderQrPreview qrData={order.qrData} qrStatus={order.qrStatus} />
            {order.qrData ? (
              <div className="rounded-[18px] bg-slate-50 p-4 text-xs leading-6 text-slate-600">
                Полные данные QR:
                <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-all font-mono text-[11px] text-slate-700">
                  {order.qrData}
                </pre>
              </div>
            ) : null}
          </div>
        </SectionCard>

        <SectionCard
          title="Подтверждение оплаты"
          description="Никакого 'взять в работу' больше нет. Здесь только подтверждение факта оплаты."
          className="h-full"
        >
          {payable ? (
            <div className="space-y-5">
              <div className="rounded-[22px] border border-rose-200 bg-rose-50 px-4 py-4 text-sm leading-6 text-rose-800">
                Заявка еще не оплачена. После оплаты нажмите кнопку ниже, и мы сразу отправим подтверждение обратно в CryptoBot.
              </div>
              <div>
                <label className="mb-2 block text-sm font-medium text-slate-700">
                  Комментарий к оплате
                </label>
                <textarea
                  value={comment}
                  onChange={(event) => setComment(event.target.value)}
                  placeholder="Например: оплачено вручную с основного кошелька"
                  className="app-textarea"
                />
              </div>
              <button
                type="button"
                onClick={handleMarkPaid}
                disabled={isSubmittingPaid}
                className="inline-flex w-full items-center justify-center rounded-2xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white transition duration-200 hover:-translate-y-0.5 hover:bg-emerald-700 disabled:cursor-not-allowed disabled:translate-y-0 disabled:opacity-60"
              >
                {isSubmittingPaid ? "Отправляем..." : "Оплатил"}
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-[22px] border border-emerald-200 bg-emerald-50 px-4 py-4 text-sm leading-6 text-emerald-800">
                Заявка уже отмечена как оплаченная. Карточка специально подсвечена зеленым, чтобы это было видно сразу.
              </div>
              <StatusBadge tone={getRemoteConfirmTone(order.remoteConfirmStatus)}>
                {getRemoteConfirmLabel(order.remoteConfirmStatus)}
              </StatusBadge>
              {order.remoteConfirmError ? (
                <div className="rounded-[18px] border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                  {order.remoteConfirmError}
                </div>
              ) : null}
            </div>
          )}
        </SectionCard>
      </div>

      <SectionCard
        title="Детали заявки"
        description="Сюда собраны источник, внешний ордер и технические признаки, если понадобится ручная сверка."
      >
        <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <DetailItem label="Источник" value={order.sourceConnection?.title || "Не указано"} />
          <DetailItem label="Внешний ордер" value={order.incomingOrder?.externalOrderId || "Не указано"} />
          <DetailItem label="Мерчант" value={order.incomingOrder?.merchantTitle || "Не указано"} />
          <DetailItem label="Сумма источника" value={order.incomingOrder ? formatMoney(order.incomingOrder.fiatAmount, order.incomingOrder.fiatCurrency) : "Не указано"} />
          <DetailItem label="Тип события" value={order.incomingOrder?.eventType || "Не указано"} />
          <DetailItem label="Время у источника" value={formatDateTime(order.incomingOrder?.sourceCreatedAt)} />
          <DetailItem label="Оператор" value={order.operator?.name || "Автоматически назначится при оплате"} />
          <DetailItem label="Подтверждение" value={getRemoteConfirmLabel(order.remoteConfirmStatus)} />
          <DetailItem label="Ошибка подтверждения" value={order.remoteConfirmError || "Нет"} />
          <DetailItem label="Комментарий" value={order.comment || "Комментарий пока не добавлен"} className="sm:col-span-2 xl:col-span-3" />
        </dl>
      </SectionCard>
    </div>
  );
}

function DetailItem({
  label,
  value,
  className,
}: {
  label: string;
  value: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <div className="text-sm font-medium text-slate-500">{label}</div>
      <div className="mt-2 text-sm leading-6 text-slate-900">{value}</div>
    </div>
  );
}
