"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  EmptyState,
  PageHeader,
  SectionCard,
  StatCard,
  StatusBadge,
} from "@/components/ui/app-shell";
import {
  formatDateTime,
  formatMoney,
  formatNumber,
  formatShortId,
} from "@/lib/formatting";

type LogItem = {
  id: string;
  accountTitle: string | null;
  attemptType: string;
  result: string;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
  amount: number | null;
  caughtOrderId: string | null;
};

type LogsResponse = {
  items: LogItem[];
  total: number;
};

export function LogsPage() {
  const [sourceConnectionId, setSourceConnectionId] = useState("");
  const [result, setResult] = useState("");
  const [errorCode, setErrorCode] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [limit, setLimit] = useState(50);

  const { data, isLoading } = useQuery<LogsResponse>({
    queryKey: ["logs", sourceConnectionId, result, errorCode, from, to, limit],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (sourceConnectionId) params.set("sourceConnectionId", sourceConnectionId);
      if (result) params.set("result", result);
      if (errorCode) params.set("errorCode", errorCode);
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      params.set("limit", String(limit));

      const response = await fetch(`/api/logs?${params.toString()}`);
      if (!response.ok) throw new Error("Не удалось загрузить логи");
      return (await response.json()) as LogsResponse;
    },
  });

  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const errorCount = items.filter((item) => item.result === "ERROR").length;
  const successCount = items.filter((item) => item.result === "SUCCESS").length;

  function resetFilters() {
    setSourceConnectionId("");
    setResult("");
    setErrorCode("");
    setFrom("");
    setTo("");
    setLimit(50);
  }

  return (
    <div className="space-y-6 page-enter">
      <PageHeader
        eyebrow="Логи"
        title="Журнал событий"
        description="Фильтруйте попытки обработки по источнику, результату и коду ошибки. Это самый быстрый способ понять, где и когда возникла проблема."
        actions={
          <button type="button" onClick={resetFilters} className="app-button-secondary">
            Сбросить фильтры
          </button>
        }
      />

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Найдено записей" value={formatNumber(total)} hint="Всего по текущему набору фильтров" tone="neutral" />
        <StatCard label="Успешных на экране" value={formatNumber(successCount)} hint="Текущая выборка" tone="success" />
        <StatCard label="Ошибок на экране" value={formatNumber(errorCount)} hint="Текущая выборка" tone="danger" />
        <StatCard label="Лимит загрузки" value={formatNumber(limit)} hint="Максимум 100 записей за запрос" tone="brand" />
      </div>

      <SectionCard
        title="Фильтры"
        description="Вы можете сузить выдачу по ID подключения, результату, интервалу дат и конкретному коду ошибки."
      >
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-6">
          <label className="space-y-2 xl:col-span-2">
            <span className="text-sm font-medium text-slate-700">ID подключения</span>
            <input
              type="text"
              value={sourceConnectionId}
              onChange={(event) => setSourceConnectionId(event.target.value)}
              placeholder="Например, clx..."
              className="app-input"
            />
          </label>

          <label className="space-y-2">
            <span className="text-sm font-medium text-slate-700">Результат</span>
            <select
              value={result}
              onChange={(event) => setResult(event.target.value)}
              className="app-select"
            >
              <option value="">Все</option>
              <option value="SUCCESS">SUCCESS</option>
              <option value="ERROR">ERROR</option>
            </select>
          </label>

          <label className="space-y-2">
            <span className="text-sm font-medium text-slate-700">Код ошибки</span>
            <input
              type="text"
              value={errorCode}
              onChange={(event) => setErrorCode(event.target.value)}
              placeholder="401, 429..."
              className="app-input"
            />
          </label>

          <label className="space-y-2">
            <span className="text-sm font-medium text-slate-700">Дата от</span>
            <input
              type="date"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
              className="app-input"
            />
          </label>

          <label className="space-y-2">
            <span className="text-sm font-medium text-slate-700">Дата до</span>
            <input
              type="date"
              value={to}
              onChange={(event) => setTo(event.target.value)}
              className="app-input"
            />
          </label>

          <label className="space-y-2">
            <span className="text-sm font-medium text-slate-700">Лимит</span>
            <input
              type="number"
              value={limit}
              onChange={(event) => setLimit(Number(event.target.value) || 50)}
              min={1}
              max={100}
              className="app-input"
            />
          </label>
        </div>
      </SectionCard>

      <SectionCard
        title="Результаты"
        description="В этой таблице удобно искать повторяющиеся ошибки и сопоставлять их с конкретными подключениями и суммами заказов."
      >
        {isLoading ? (
          <p className="text-sm text-slate-500">Загружаем записи журнала...</p>
        ) : items.length === 0 ? (
          <EmptyState
            title="Совпадений не найдено"
            description="Попробуйте изменить фильтры или увеличить лимит. Возможно, по текущим условиям событий просто не было."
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
                  <th>Заказ</th>
                  <th className="text-right">Сумма</th>
                  <th>Сообщение</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td>{formatDateTime(item.createdAt)}</td>
                    <td>{item.accountTitle || "Источник не указан"}</td>
                    <td>{item.attemptType}</td>
                    <td>
                      <StatusBadge tone={item.result === "SUCCESS" ? "success" : "danger"} size="sm">
                        {item.result === "SUCCESS" ? "Успех" : "Ошибка"}
                      </StatusBadge>
                    </td>
                    <td>
                      {item.errorCode ? (
                        <span className="rounded-full bg-slate-100 px-2 py-1 font-mono text-xs text-slate-600">
                          {item.errorCode}
                        </span>
                      ) : (
                        "-"
                      )}
                    </td>
                    <td>{item.caughtOrderId ? formatShortId(item.caughtOrderId) : "-"}</td>
                    <td className="text-right font-semibold text-slate-900">
                      {item.amount ? formatMoney(item.amount) : "-"}
                    </td>
                    <td className="max-w-md text-slate-600">{item.errorMessage || "-"}</td>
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
