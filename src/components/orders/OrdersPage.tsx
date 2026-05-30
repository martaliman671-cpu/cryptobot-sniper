"use client";

import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useOrderNotifications } from "@/hooks/useOrderNotifications";
import { useLoopingAlertSound } from "@/hooks/useLoopingAlertSound";
import { cn, EmptyState, PageHeader, SectionCard, StatCard, StatusBadge, getErrorText } from "@/components/ui/app-shell";
import { formatDateTime, formatMoney, formatNumber, formatShortId } from "@/lib/formatting";
import {
  OrderPaymentBadge,
  OrderQrPreview,
  getOrderCardClassName,
  getOrderPaymentLabel,
  getRemoteConfirmLabel,
  getRemoteConfirmTone,
  isPaidOrder,
  isPayableOrder,
  isQrQueueOrder,
} from "@/components/orders/order-ui";

type CaughtOrder = {
  id: string;
  amount: number;
  status: string;
  qrStatus: string;
  qrData: string | null;
  createdAt: string;
  processedAt?: string | null;
  remoteConfirmStatus?: string | null;
  remoteConfirmError?: string | null;
  sourceConnection?: { title: string | null } | null;
};

function useCaughtOrders() {
  return useQuery<CaughtOrder[]>({
    queryKey: ["caught-orders"],
    queryFn: async () => {
      const response = await fetch("/api/caught-orders");
      if (!response.ok) throw new Error("Не удалось загрузить заявки");
      return (await response.json()) as CaughtOrder[];
    },
    refetchInterval: 5000,
  });
}

export function OrdersPage() {
  const queryClient = useQueryClient();
  const activeMarkPaidOrderIdRef = useRef<string | null>(null);
  const [activeMarkPaidOrderId, setActiveMarkPaidOrderId] = useState<string | null>(null);

  useOrderNotifications({
    playSound: true,
    onEvent: () => queryClient.invalidateQueries({ queryKey: ["caught-orders"] }),
  });

  const { data: orders = [], isLoading } = useCaughtOrders();

  const qrQueueOrders = [...orders]
    .filter((order) => isQrQueueOrder(order.status))
    .sort((left, right) => {
      const leftPriority = isPayableOrder(left.status) ? 0 : 1;
      const rightPriority = isPayableOrder(right.status) ? 0 : 1;
      if (leftPriority !== rightPriority) return leftPriority - rightPriority;
      return new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime();
    });

  const unpaidOrders = qrQueueOrders.filter((order) => isPayableOrder(order.status));
  const paidOrders = qrQueueOrders.filter((order) => isPaidOrder(order.status));
  const withoutQrOrders = qrQueueOrders.filter((order) => !order.qrData || order.qrStatus !== "READY");
  const unpaidAmount = unpaidOrders.reduce((sum, order) => sum + order.amount, 0);
  const otherOrders = orders.filter((order) => !isQrQueueOrder(order.status));
  const hasActiveQrAlert = qrQueueOrders.some(
    (order) =>
      isPayableOrder(order.status) &&
      order.qrStatus === "READY" &&
      Boolean(order.qrData) &&
      activeMarkPaidOrderIdRef.current !== order.id,
  );

  useLoopingAlertSound(hasActiveQrAlert);

  const markPaid = useMutation({
    mutationFn: async (id: string) => {
      const response = await fetch(`/api/caught-orders/${id}/mark-paid`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error || "Не удалось отправить подтверждение оплаты");
      return payload;
    },
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: ["caught-orders"] });
      return { previousOrders: queryClient.getQueryData<CaughtOrder[]>(["caught-orders"]) };
    },
    onError: (_error, _id, context) => {
      if (context?.previousOrders) {
        queryClient.setQueryData(["caught-orders"], context.previousOrders);
      }
    },
    onSettled: () => {
      window.setTimeout(() => {
        activeMarkPaidOrderIdRef.current = null;
        setActiveMarkPaidOrderId(null);
        queryClient.invalidateQueries({ queryKey: ["caught-orders"] });
      }, 1500);
    },
  });

  const mutationError = markPaid.isError ? getErrorText(markPaid.error) : "";

  function handleMarkPaid(id: string) {
    if (activeMarkPaidOrderIdRef.current) return;
    activeMarkPaidOrderIdRef.current = id;
    setActiveMarkPaidOrderId(id);
    markPaid.mutate(id);
  }

  return (
    <div className="space-y-6 page-enter">
      <PageHeader
        eyebrow="Очередь QR-кодов"
        title="Пришла заявка - сразу оплачиваем"
        description="Без этапа 'взять в работу'. Красные карточки еще не оплачены, зеленые уже подтверждены. Кнопка одна: 'Оплатил'."
        actions={
          <>
            <Link href="/analytics" className="app-button-secondary">
              Открыть аналитику
            </Link>
            <Link href="/logs" className="app-button-secondary">
              Смотреть логи
            </Link>
          </>
        }
      />

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Не оплачены" value={formatNumber(unpaidOrders.length)} hint="Новые заявки, которые ждут оплаты" tone="danger" />
        <StatCard label="Оплачены" value={formatNumber(paidOrders.length)} hint="Заявки, по которым уже ушло подтверждение" tone="success" />
        <StatCard label="Без QR" value={formatNumber(withoutQrOrders.length)} hint="Их стоит проверить отдельно" tone="warning" />
        <StatCard label="Сумма к оплате" value={formatMoney(unpaidAmount)} hint="Общий объем неоплаченных заявок" tone="brand" />
      </div>

      {mutationError ? (
        <div className="rounded-[22px] border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {mutationError}
        </div>
      ) : null}

      <SectionCard
        title="Очередь оплаты"
        description="QR виден сразу в карточке. Если оплата прошла, нажмите 'Оплатил' и система отправит подтверждение обратно в CryptoBot."
      >
        {isLoading ? (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }).map((_, index) => (
              <div key={index} className="app-card h-[420px] animate-pulse bg-white/60" />
            ))}
          </div>
        ) : qrQueueOrders.length === 0 ? (
          <EmptyState
            title="Очередь пустая"
            description="Сейчас нет заявок с QR-кодами в рабочих статусах. Как только парсер подтянет новый заказ, он сразу появится здесь."
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {qrQueueOrders.map((order) => {
              const payable = isPayableOrder(order.status);
              const paid = isPaidOrder(order.status);
              const isPending = activeMarkPaidOrderId === order.id;
              const isAnotherOrderPending = activeMarkPaidOrderId !== null && activeMarkPaidOrderId !== order.id;

              return (
                <div
                  key={order.id}
                  className={cn(
                    "app-card flex h-full flex-col gap-4 border-2 p-5",
                    getOrderCardClassName(order.status),
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <OrderPaymentBadge status={order.status} />
                      <div className="font-display mt-4 text-3xl font-semibold text-slate-950">
                        {formatMoney(order.amount)}
                      </div>
                    </div>
                    <StatusBadge tone={getRemoteConfirmTone(order.remoteConfirmStatus)} size="sm">
                      {paid ? getRemoteConfirmLabel(order.remoteConfirmStatus) : "Ждет оплаты"}
                    </StatusBadge>
                  </div>

                  <OrderQrPreview
                    qrData={order.qrData}
                    qrStatus={order.qrStatus}
                    compact
                    concealed={paid || isPending}
                  />

                  <div className="space-y-2 text-sm text-slate-700">
                    <div className="font-medium text-slate-950">
                      {order.sourceConnection?.title || "Источник не указан"}
                    </div>
                    <div>Создана {formatDateTime(order.createdAt)}</div>
                    <div>{formatShortId(order.id)}</div>
                    {order.remoteConfirmError ? (
                      <div className="rounded-[16px] border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800">
                        {order.remoteConfirmError}
                      </div>
                    ) : null}
                  </div>

                  <div className="mt-auto flex flex-wrap gap-2">
                    <Link href={`/orders/${order.id}`} className="app-button-secondary flex-1">
                      Открыть заявку
                    </Link>
                    {payable ? (
                      <button
                        type="button"
                        onClick={() => handleMarkPaid(order.id)}
                        disabled={isPending || isAnotherOrderPending}
                        className="inline-flex flex-1 items-center justify-center rounded-2xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white transition duration-200 hover:-translate-y-0.5 hover:bg-emerald-700 disabled:cursor-not-allowed disabled:translate-y-0 disabled:opacity-60"
                      >
                        {isPending ? "Отправляем..." : isAnotherOrderPending ? "Подождите..." : "Оплатил"}
                      </button>
                    ) : (
                      <div className="inline-flex flex-1 items-center justify-center rounded-2xl border border-emerald-200 bg-emerald-100 px-4 py-3 text-sm font-semibold text-emerald-800">
                        {getOrderPaymentLabel(order.status)}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>

      <SectionCard
        title="Другие статусы"
        description="Здесь остаются только спорные, отмененные и ошибочные заявки, которые уже не относятся к обычной очереди оплаты."
      >
        {otherOrders.length === 0 ? (
          <EmptyState
            title="Проблемных заявок нет"
            description="Все текущие заявки находятся в обычной очереди оплаты или уже успешно отмечены как оплаченные."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="app-table">
              <thead>
                <tr>
                  <th>Заявка</th>
                  <th>Источник</th>
                  <th>Статус</th>
                  <th>Создана</th>
                  <th className="text-right">Сумма</th>
                </tr>
              </thead>
              <tbody>
                {otherOrders.slice(0, 20).map((order) => (
                  <tr key={order.id}>
                    <td>
                      <Link href={`/orders/${order.id}`} className="font-medium text-slate-900 transition hover:text-cyan-700">
                        {formatShortId(order.id)}
                      </Link>
                    </td>
                    <td>{order.sourceConnection?.title || "Источник не указан"}</td>
                    <td>
                      <OrderPaymentBadge status={order.status} />
                    </td>
                    <td>{formatDateTime(order.processedAt || order.createdAt)}</td>
                    <td className="text-right font-semibold text-slate-900">{formatMoney(order.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>
    </div>
  );
}
