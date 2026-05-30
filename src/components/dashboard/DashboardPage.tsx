"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { EmptyState, PageHeader, SectionCard, StatCard, StatusBadge, type Tone } from "@/components/ui/app-shell";
import { formatDateTime, formatMoney, formatNumber, formatPercent, formatShortId } from "@/lib/formatting";
import {
  OrderPaymentBadge,
  OrderQrPreview,
  getOrderCardClassName,
  getRemoteConfirmLabel,
  getRemoteConfirmTone,
  isPaidOrder,
  isPayableOrder,
  isQrQueueOrder,
} from "@/components/orders/order-ui";

type DashboardSummary = {
  successful: number;
  attempts: number;
  total: number;
  caughtOrdersCount: number;
  totalIncome: number;
  income24h: number;
  income1dAgo: number;
  income2dAgo: number;
  accountsStarted: number;
  accountsAnalysis: number;
  errorsByCode: Record<string, number>;
  conversionPercent: number;
};

type RecentError = {
  id: string;
  accountTitle: string | null;
  sourceConnectionTitle: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
};

type CaughtOrder = {
  id: string;
  amount: number;
  status: string;
  qrStatus: string;
  qrData: string | null;
  createdAt: string;
  remoteConfirmStatus?: string | null;
  sourceConnection?: { title: string | null } | null;
};

function useSummary() {
  return useQuery<DashboardSummary>({
    queryKey: ["dashboard", "summary"],
    queryFn: async () => {
      const response = await fetch("/api/dashboard/summary");
      if (!response.ok) throw new Error("Не удалось загрузить сводку");
      return (await response.json()) as DashboardSummary;
    },
    refetchInterval: 5000,
  });
}

function useRecentErrors() {
  return useQuery<RecentError[]>({
    queryKey: ["dashboard", "recent-errors"],
    queryFn: async () => {
      const response = await fetch("/api/dashboard/recent-errors?limit=10");
      if (!response.ok) throw new Error("Не удалось загрузить ошибки");
      return (await response.json()) as RecentError[];
    },
    refetchInterval: 5000,
  });
}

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

export function DashboardPage() {
  const { data: summary, isLoading: summaryLoading } = useSummary();
  const { data: errors = [], isLoading: errorsLoading } = useRecentErrors();
  const { data: orders = [], isLoading: ordersLoading } = useCaughtOrders();

  const qrQueueOrders = orders.filter((order) => isQrQueueOrder(order.status));
  const unpaidOrders = qrQueueOrders.filter((order) => isPayableOrder(order.status));
  const paidOrders = qrQueueOrders.filter((order) => isPaidOrder(order.status));
  const withoutQrOrders = qrQueueOrders.filter((order) => !order.qrData || order.qrStatus !== "READY");
  const errorCodes = summary ? Object.entries(summary.errorsByCode).filter(([, count]) => count > 0) : [];

  const metrics = summary
    ? [
        {
          label: "Не оплачены",
          value: formatNumber(unpaidOrders.length),
          hint: "Красные карточки в очереди QR",
          tone: "danger" as Tone,
        },
        {
          label: "Оплачены",
          value: formatNumber(paidOrders.length),
          hint: "Зеленые карточки уже подтверждены",
          tone: "success" as Tone,
        },
        {
          label: "Всего событий",
          value: formatNumber(summary.total),
          hint: `${formatNumber(summary.attempts)} попыток обработки`,
          tone: "neutral" as Tone,
        },
        {
          label: "Выручка",
          value: formatMoney(summary.totalIncome),
          hint: `За 24 часа: ${formatMoney(summary.income24h)}`,
          tone: "brand" as Tone,
        },
        {
          label: "Без QR",
          value: formatNumber(withoutQrOrders.length),
          hint: "Им нужно дождаться или проверить QR",
          tone: "warning" as Tone,
        },
        {
          label: "Конверсия",
          value: formatPercent(summary.conversionPercent),
          hint: `${formatNumber(summary.accountsStarted)} активных подключений`,
          tone: "info" as Tone,
        },
      ]
    : [];

  return (
    <div className="space-y-6 page-enter">
      <PageHeader
        eyebrow="Операционный обзор"
        title="Очередь оплаты и состояние системы"
        description="Парсер уже приносит заявки из CryptoBot, поэтому основной фокус теперь простой: увидеть QR, оплатить и отправить подтверждение обратно."
        actions={
          <>
            <Link href="/orders" className="app-button-primary">
              Открыть очередь QR
            </Link>
            <Link href="/analytics" className="app-button-secondary">
              Смотреть аналитику
            </Link>
          </>
        }
      />

      {summaryLoading ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="app-card h-32 animate-pulse bg-white/60" />
          ))}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
          {metrics.map((metric) => (
            <StatCard key={metric.label} label={metric.label} value={metric.value} hint={metric.hint} tone={metric.tone} />
          ))}
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-[1.2fr_0.8fr]">
        <SectionCard
          title="Состояние системы"
          description="Здесь видно, сколько источников работает, есть ли ошибки по кодам и не копятся ли неоплаченные заявки."
          className="h-full"
        >
          {summary ? (
            <>
              <div className="grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
                <div className="rounded-[24px] bg-slate-950 p-5 text-white">
                  <div className="text-sm text-slate-300">Активные подключения</div>
                  <div className="font-display mt-4 text-5xl font-semibold">{formatNumber(summary.accountsStarted)}</div>
                  <p className="mt-4 text-sm leading-6 text-slate-300">
                    {summary.accountsStarted > 0
                      ? "Источники в работе, новые заказы будут подтягиваться автоматически."
                      : "Подключения остановлены. Пока источник не запущен, новые QR-заявки не появятся."}
                  </p>
                </div>

                <div className="space-y-4">
                  <div className="rounded-[24px] bg-rose-50 p-5 text-rose-950">
                    <div className="text-sm font-medium text-rose-700">Не оплачено</div>
                    <div className="font-display mt-3 text-3xl font-semibold">{formatNumber(unpaidOrders.length)}</div>
                    <p className="mt-2 text-sm text-rose-800">
                      Это заявки, которые уже пришли и ждут только оплаты и подтверждения.
                    </p>
                  </div>

                  <div className="rounded-[24px] bg-emerald-50 p-5 text-emerald-950">
                    <div className="text-sm font-medium text-emerald-700">Уже оплачено</div>
                    <div className="font-display mt-3 text-3xl font-semibold">{formatNumber(paidOrders.length)}</div>
                    <p className="mt-2 text-sm text-emerald-800">
                      Зеленые карточки видны сразу и не теряются среди новых заявок.
                    </p>
                  </div>
                </div>
              </div>

              <div className="mt-6">
                <div className="mb-3 text-sm font-medium text-slate-600">Ошибки по кодам</div>
                {errorCodes.length === 0 ? (
                  <p className="rounded-[20px] border border-dashed border-slate-300 bg-slate-50/80 px-4 py-5 text-sm text-slate-500">
                    Критичных повторяющихся ошибок сейчас не видно. Можно спокойно работать с очередью оплаты.
                  </p>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    {errorCodes.map(([code, count]) => (
                      <div key={code} className="rounded-[22px] border border-rose-100 bg-rose-50 p-4">
                        <div className="text-sm font-medium text-rose-700">Код {code}</div>
                        <div className="font-display mt-3 text-3xl font-semibold text-rose-950">{formatNumber(count)}</div>
                        <p className="mt-2 text-sm text-rose-700">Если код повторяется, зайдите в логи и проверьте источник.</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            <p className="text-sm text-slate-500">Сводка пока недоступна.</p>
          )}
        </SectionCard>

        <SectionCard
          title="Последние ошибки"
          description="Если что-то пошло не так при подтягивании или подтверждении, отсюда удобно перейти в лог и разобраться."
          actions={<Link href="/logs" className="app-button-secondary">Открыть логи</Link>}
          className="h-full"
        >
          {errorsLoading ? (
            <p className="text-sm text-slate-500">Загружаем последние ошибки...</p>
          ) : errors.length === 0 ? (
            <EmptyState title="Ошибок не найдено" description="За последние проверки система не вернула заметных ошибок. Это хороший момент, чтобы заняться оплатой очереди." />
          ) : (
            <div className="space-y-3">
              {errors.slice(0, 5).map((error) => (
                <div key={error.id} className="rounded-[22px] border border-slate-200/70 bg-slate-50/80 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="font-medium text-slate-900">{error.accountTitle || error.sourceConnectionTitle || "Подключение без названия"}</div>
                      <p className="mt-1 text-sm leading-6 text-slate-600">{error.errorMessage || `Сработал код ошибки ${error.errorCode || "UNKNOWN"}.`}</p>
                    </div>
                    <StatusBadge tone="danger">{error.errorCode || "ERROR"}</StatusBadge>
                  </div>
                  <div className="mt-3 text-xs text-slate-500">{formatDateTime(error.createdAt)}</div>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      </div>

      <SectionCard
        title="Последние QR-заявки"
        description="Сразу видно, что еще нужно оплатить, а что уже подтверждено. Красное означает 'не оплачено', зеленое - 'оплачено'."
        actions={<Link href="/orders" className="app-button-secondary">Перейти к полной очереди</Link>}
      >
        {ordersLoading ? (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, index) => (
              <div key={index} className="app-card h-[360px] animate-pulse bg-white/60" />
            ))}
          </div>
        ) : qrQueueOrders.length === 0 ? (
          <EmptyState title="Очередь пуста" description="Новые QR-заявки появятся здесь автоматически, как только парсер получит их из CryptoBot." />
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {[...qrQueueOrders]
              .sort((left, right) => {
                const leftPriority = isPayableOrder(left.status) ? 0 : 1;
                const rightPriority = isPayableOrder(right.status) ? 0 : 1;
                if (leftPriority !== rightPriority) return leftPriority - rightPriority;
                return new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime();
              })
              .slice(0, 8)
              .map((order) => (
                <Link
                  key={order.id}
                  href={`/orders/${order.id}`}
                  className={`app-card group block border-2 p-5 transition duration-200 hover:-translate-y-1 hover:shadow-[0_20px_50px_rgba(15,23,42,0.12)] ${getOrderCardClassName(order.status)}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <OrderPaymentBadge status={order.status} />
                      <div className="font-display mt-4 text-3xl font-semibold text-slate-950">{formatMoney(order.amount)}</div>
                    </div>
                    <StatusBadge tone={getRemoteConfirmTone(order.remoteConfirmStatus)} size="sm">
                      {getRemoteConfirmLabel(order.remoteConfirmStatus)}
                    </StatusBadge>
                  </div>

                  <div className="mt-4">
                    <OrderQrPreview
                      qrData={order.qrData}
                      qrStatus={order.qrStatus}
                      compact
                      concealed={isPaidOrder(order.status)}
                    />
                  </div>

                  <div className="mt-4 space-y-2">
                    <div className="text-sm font-medium text-slate-900">{order.sourceConnection?.title || "Источник не указан"}</div>
                    <div className="text-sm text-slate-500">Создана {formatDateTime(order.createdAt)}</div>
                  </div>

                  <div className="mt-5 flex items-center justify-between text-sm text-slate-500">
                    <span>{formatShortId(order.id)}</span>
                    <span className="font-semibold text-slate-900 transition group-hover:text-cyan-600">Открыть заявку</span>
                  </div>
                </Link>
              ))}
          </div>
        )}
      </SectionCard>
    </div>
  );
}
