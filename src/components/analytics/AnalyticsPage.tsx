"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  EmptyState,
  PageHeader,
  SectionCard,
  StatCard,
  StatusBadge,
  type Tone,
} from "@/components/ui/app-shell";
import {
  formatDateTime,
  formatMoney,
  formatNumber,
  formatPercent,
  formatShortDate,
} from "@/lib/formatting";

type DashboardSummary = {
  successful: number;
  attempts: number;
  total: number;
  caughtOrdersCount: number;
  totalIncome: number;
  income24h: number;
  income1dAgo: number;
  conversionPercent: number;
};

type IncomePoint = [string, number];

type ErrorPoint = {
  code: string;
  count: number;
};

type Attempt = {
  id: string;
  createdAt: string;
  accountTitle: string | null;
  attemptType: string;
  result: string;
  errorCode: string | null;
  amount: number | null;
};

function useSummary() {
  return useQuery<DashboardSummary>({
    queryKey: ["dashboard", "summary"],
    queryFn: async () => {
      const response = await fetch("/api/dashboard/summary");
      if (!response.ok) throw new Error("Не удалось загрузить сводку");
      return (await response.json()) as DashboardSummary;
    },
  });
}

function useIncomeChart() {
  return useQuery<IncomePoint[]>({
    queryKey: ["dashboard", "income-chart"],
    queryFn: async () => {
      const response = await fetch("/api/dashboard/income-chart?days=14");
      if (!response.ok) throw new Error("Не удалось загрузить динамику дохода");
      return (await response.json()) as IncomePoint[];
    },
  });
}

function useErrorsChart() {
  return useQuery<ErrorPoint[]>({
    queryKey: ["dashboard", "errors-chart"],
    queryFn: async () => {
      const response = await fetch("/api/dashboard/errors-chart");
      if (!response.ok) throw new Error("Не удалось загрузить статистику ошибок");
      return (await response.json()) as ErrorPoint[];
    },
  });
}

function useRecentAttempts() {
  return useQuery<Attempt[]>({
    queryKey: ["dashboard", "recent-attempts"],
    queryFn: async () => {
      const response = await fetch("/api/dashboard/recent-attempts?limit=20");
      if (!response.ok) throw new Error("Не удалось загрузить последние попытки");
      return (await response.json()) as Attempt[];
    },
  });
}

export function AnalyticsPage() {
  const { data: summary, isLoading: summaryLoading } = useSummary();
  const { data: incomeData = [], isLoading: incomeLoading } = useIncomeChart();
  const { data: errorsData = [], isLoading: errorsLoading } = useErrorsChart();
  const { data: attempts = [], isLoading: attemptsLoading } = useRecentAttempts();

  const maxIncome = Math.max(...incomeData.map(([, value]) => value), 1);
  const maxErrorCount = Math.max(...errorsData.map((item) => item.count), 1);

  return (
    <div className="space-y-6 page-enter">
      <PageHeader
        eyebrow="Аналитика"
        title="Показатели и динамика"
        description="Здесь собраны ключевые метрики по потоку, доходу и ошибкам. Экран помогает быстро понять тренд и заметить отклонения."
        actions={
          <>
            <Link href="/orders" className="app-button-secondary">
              Перейти к заявкам
            </Link>
            <Link href="/logs" className="app-button-secondary">
              Проверить логи
            </Link>
          </>
        }
      />

      {summaryLoading ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
          {Array.from({ length: 5 }).map((_, index) => (
            <div key={index} className="app-card h-32 animate-pulse bg-white/60" />
          ))}
        </div>
      ) : summary ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
          <StatCard label="Успешно" value={formatNumber(summary.successful)} hint="Успешно завершенные обработки" tone="success" />
          <StatCard label="Попыток" value={formatNumber(summary.attempts)} hint={`${formatNumber(summary.total)} всего входящих событий`} tone="neutral" />
          <StatCard label="Конверсия" value={formatPercent(summary.conversionPercent)} hint="Отношение успешных обработок к числу попыток" tone="brand" />
          <StatCard label="Общий доход" value={formatMoney(summary.totalIncome)} hint="Сумма по успешным заявкам" tone="info" />
          <StatCard label="За 24 часа" value={formatMoney(summary.income24h)} hint={`За прошлые 24 часа: ${formatMoney(summary.income1dAgo)}`} tone="warning" />
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[1.15fr_0.85fr]">
        <SectionCard
          title="Доход по дням"
          description="Последние 14 дней в понятном горизонтальном графике. Чем длиннее полоса, тем выше доход в этот день."
          className="h-full"
        >
          {incomeLoading ? (
            <p className="text-sm text-slate-500">Загружаем динамику дохода...</p>
          ) : incomeData.length === 0 ? (
            <EmptyState
              title="Данных по доходу пока нет"
              description="Как только появятся успешные заявки, график начнет заполняться автоматически."
            />
          ) : (
            <div className="space-y-4">
              {incomeData.map(([date, value]) => (
                <div key={date} className="grid gap-3 md:grid-cols-[90px_minmax(0,1fr)_120px] md:items-center">
                  <div className="text-sm font-medium text-slate-600">{formatShortDate(date)}</div>
                  <div className="h-3 rounded-full bg-slate-100">
                    <div
                      className="h-3 rounded-full bg-gradient-to-r from-cyan-500 via-sky-500 to-emerald-400"
                      style={{ width: `${Math.max((value / maxIncome) * 100, value > 0 ? 6 : 0)}%` }}
                    />
                  </div>
                  <div className="text-right text-sm font-semibold text-slate-900">
                    {formatMoney(value)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </SectionCard>

        <SectionCard
          title="Ошибки по кодам"
          description="Рейтинг кодов помогает быстро увидеть, какие проблемы встречаются чаще всего."
          className="h-full"
        >
          {errorsLoading ? (
            <p className="text-sm text-slate-500">Загружаем статистику ошибок...</p>
          ) : errorsData.length === 0 ? (
            <EmptyState
              title="Ошибок не найдено"
              description="Система пока не накопила заметных ошибок. Это означает, что поток проходит спокойно или данных еще мало."
            />
          ) : (
            <div className="space-y-4">
              {errorsData.map((item) => (
                <div key={item.code} className="space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <StatusBadge tone={getErrorTone(item.code)}>Код {item.code}</StatusBadge>
                      <span className="text-sm text-slate-500">Частота появления</span>
                    </div>
                    <div className="text-sm font-semibold text-slate-900">{formatNumber(item.count)}</div>
                  </div>
                  <div className="h-3 rounded-full bg-slate-100">
                    <div
                      className="h-3 rounded-full bg-gradient-to-r from-rose-500 via-orange-500 to-amber-300"
                      style={{ width: `${Math.max((item.count / maxErrorCount) * 100, 8)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      </div>

      <SectionCard
        title="Последние попытки обработки"
        description="Лента ниже показывает последние события в системе: источник, результат, код ошибки и сумму связанной заявки."
      >
        {attemptsLoading ? (
          <p className="text-sm text-slate-500">Загружаем историю попыток...</p>
        ) : attempts.length === 0 ? (
          <EmptyState
            title="Событий пока нет"
            description="Как только система начнет обрабатывать входящие события, последние попытки появятся в этой таблице."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="app-table">
              <thead>
                <tr>
                  <th>Время</th>
                  <th>Источник</th>
                  <th>Тип</th>
                  <th>Результат</th>
                  <th>Код</th>
                  <th className="text-right">Сумма</th>
                </tr>
              </thead>
              <tbody>
                {attempts.map((attempt) => (
                  <tr key={attempt.id}>
                    <td>{formatDateTime(attempt.createdAt)}</td>
                    <td>{attempt.accountTitle || "Источник не указан"}</td>
                    <td>{attempt.attemptType}</td>
                    <td>
                      <StatusBadge tone={attempt.result === "SUCCESS" ? "success" : "danger"} size="sm">
                        {attempt.result === "SUCCESS" ? "Успех" : "Ошибка"}
                      </StatusBadge>
                    </td>
                    <td>
                      {attempt.errorCode ? (
                        <span className="rounded-full bg-slate-100 px-2 py-1 font-mono text-xs text-slate-600">
                          {attempt.errorCode}
                        </span>
                      ) : (
                        "-"
                      )}
                    </td>
                    <td className="text-right font-semibold text-slate-900">
                      {attempt.amount ? formatMoney(attempt.amount) : "-"}
                    </td>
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

function getErrorTone(code: string): Tone {
  if (["401", "403"].includes(code)) return "danger";
  if (["429", "502"].includes(code)) return "warning";
  return "neutral";
}
