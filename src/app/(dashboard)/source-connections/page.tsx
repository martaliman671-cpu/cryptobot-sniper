"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import {
  EmptyState,
  PageHeader,
  SectionCard,
  StatCard,
  StatusBadge,
  getErrorText,
  type Tone,
} from "@/components/ui/app-shell";
import {
  formatDateTime,
  formatNumber,
  formatShortId,
} from "@/lib/formatting";

type Workspace = {
  id: string;
  title: string;
  slug: string;
};

type SourceConnection = {
  id: string;
  title: string;
  status: string;
  accessTokenMasked: string;
  runtimeMode: "MOCK" | "LIVE_BROWSER_TOKEN";
  apiBaseUrl: string | null;
  browserDebugUrl: string | null;
  captureNodeId: string | null;
  confirmMethodId: string | null;
  requestTimeoutMs: number | null;
  minTakeAmountRub: number | null;
  maxTakeAmountRub: number | null;
  syncMode: string;
  isActive: boolean;
  ownerUserId: string | null;
  ownerUserName: string | null;
  ownerUserEmail: string | null;
  createdAt: string;
  lastSyncedAt: string | null;
  tokenLastValidatedAt: string | null;
  lastErrorKind: string | null;
  lastErrorMessage: string | null;
  lastHttpStatus: number | null;
};

type ConnectionDraft = {
  title: string;
  accessToken: string;
  runtimeMode: "MOCK" | "LIVE_BROWSER_TOKEN";
  apiBaseUrl: string;
  browserDebugUrl: string;
  captureNodeId: string;
  confirmMethodId: string;
  requestTimeoutMs: string;
  minTakeAmountRub: string;
  maxTakeAmountRub: string;
};

function toConnectionDraft(connection: SourceConnection): ConnectionDraft {
  return {
    title: connection.title,
    accessToken: "",
    runtimeMode: connection.runtimeMode,
    apiBaseUrl: connection.apiBaseUrl || "https://app.send.tg",
    browserDebugUrl: connection.browserDebugUrl || "",
    captureNodeId: connection.captureNodeId || "",
    confirmMethodId: connection.confirmMethodId || "",
    requestTimeoutMs: String(connection.requestTimeoutMs ?? 8000),
    minTakeAmountRub: connection.minTakeAmountRub != null ? String(connection.minTakeAmountRub) : "",
    maxTakeAmountRub: connection.maxTakeAmountRub != null ? String(connection.maxTakeAmountRub) : "",
  };
}

function useWorkspaces(enabled: boolean) {
  return useQuery<Workspace[]>({
    queryKey: ["admin", "workspaces"],
    queryFn: async () => {
      const response = await fetch("/api/admin/workspaces");
      if (!response.ok) throw new Error("Не удалось загрузить воркспейсы");
      return (await response.json()) as Workspace[];
    },
    enabled,
  });
}

function useSourceConnections(workspaceId: string | null, isAdmin: boolean) {
  const url = isAdmin && workspaceId
    ? `/api/source-connections?workspaceId=${workspaceId}`
    : "/api/source-connections";

  return useQuery<SourceConnection[]>({
    queryKey: ["source-connections", isAdmin ? workspaceId : "current"],
    queryFn: async () => {
      const response = await fetch(url);
      if (!response.ok) throw new Error("Не удалось загрузить подключения");
      return (await response.json()) as SourceConnection[];
    },
    enabled: !isAdmin || !!workspaceId,
  });
}

export default function SourceConnectionsPage() {
  const queryClient = useQueryClient();
  const { data: session } = useSession();
  const role = (session?.user as { role?: string } | undefined)?.role;
  const isAdmin = role === "SUPER_ADMIN";
  const isWorker = role === "WORKER";

  const { data: workspaces = [] } = useWorkspaces(isAdmin);
  const [adminWorkspaceId, setAdminWorkspaceId] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [newToken, setNewToken] = useState("");
  const [newRuntimeMode, setNewRuntimeMode] = useState<"MOCK" | "LIVE_BROWSER_TOKEN">("LIVE_BROWSER_TOKEN");
  const [newApiBaseUrl, setNewApiBaseUrl] = useState("https://app.send.tg");
  const [newBrowserDebugUrl, setNewBrowserDebugUrl] = useState("");
  const [newCaptureNodeId, setNewCaptureNodeId] = useState("");
  const [newConfirmMethodId, setNewConfirmMethodId] = useState("");
  const [newRequestTimeoutMs, setNewRequestTimeoutMs] = useState("8000");
  const [newMinTakeAmountRub, setNewMinTakeAmountRub] = useState("100");
  const [newMaxTakeAmountRub, setNewMaxTakeAmountRub] = useState("");
  const [actionMessage, setActionMessage] = useState("");
  const [actionError, setActionError] = useState("");
  const [actionId, setActionId] = useState("");
  const [editingId, setEditingId] = useState("");
  const [editDraft, setEditDraft] = useState<ConnectionDraft | null>(null);

  const effectiveWorkspaceId = isAdmin ? adminWorkspaceId || null : null;
  const { data: connections = [], isLoading } = useSourceConnections(effectiveWorkspaceId, isAdmin);
  const selectedWorkspace = workspaces.find((workspace) => workspace.id === adminWorkspaceId) || null;

  function buildConnectionUrl(path: string) {
    if (isAdmin && adminWorkspaceId) {
      return `${path}?workspaceId=${adminWorkspaceId}`;
    }
    return path;
  }

  const createConnection = useMutation({
    mutationFn: async () => {
      const accessToken =
        newRuntimeMode === "MOCK"
          ? newToken.trim() || `mock-local-token-${Date.now()}-seed`
          : newToken.trim();

      const body: {
        title: string;
        accessToken: string;
        runtimeMode: "MOCK" | "LIVE_BROWSER_TOKEN";
        apiBaseUrl?: string;
        browserDebugUrl?: string;
        captureNodeId?: string;
        confirmMethodId?: string;
        requestTimeoutMs?: number;
        minTakeAmountRub?: number;
        maxTakeAmountRub?: number;
        workspaceId?: string;
      } = {
        title: newTitle || "Новое подключение",
        accessToken,
        runtimeMode: newRuntimeMode,
      };

      if (newRuntimeMode === "LIVE_BROWSER_TOKEN") {
        body.apiBaseUrl = newApiBaseUrl.trim() || "https://app.send.tg";
        body.browserDebugUrl = newBrowserDebugUrl.trim() || undefined;
        body.captureNodeId = newCaptureNodeId.trim() || undefined;
        body.confirmMethodId = newConfirmMethodId.trim() || undefined;
        body.requestTimeoutMs = Number(newRequestTimeoutMs) || 8000;
        body.minTakeAmountRub = Math.max(0, Number(newMinTakeAmountRub) || 0);
        body.maxTakeAmountRub = newMaxTakeAmountRub.trim()
          ? Math.max(0, Number(newMaxTakeAmountRub) || 0)
          : undefined;
      }

      if (isAdmin && adminWorkspaceId) body.workspaceId = adminWorkspaceId;

      const response = await fetch("/api/source-connections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error((payload as { error?: string }).error || "Не удалось создать подключение");
      }

      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["source-connections"] });
      setNewTitle("");
      setNewToken("");
      setNewBrowserDebugUrl("");
      setNewCaptureNodeId("");
      setNewConfirmMethodId("");
      setNewRequestTimeoutMs("8000");
      setNewMinTakeAmountRub("100");
      setNewMaxTakeAmountRub("");
      setActionError("");
      setActionMessage("Подключение добавлено. Теперь его можно проверить и запустить.");
    },
  });

  const updateConnection = useMutation({
    mutationFn: async ({ id, draft }: { id: string; draft: ConnectionDraft }) => {
      const body: {
        title?: string;
        accessToken?: string;
        runtimeMode: "MOCK" | "LIVE_BROWSER_TOKEN";
        apiBaseUrl?: string;
        browserDebugUrl?: string;
        captureNodeId?: string;
        confirmMethodId?: string;
        requestTimeoutMs?: number;
        minTakeAmountRub?: number;
        maxTakeAmountRub?: number;
      } = {
        title: draft.title.trim(),
        runtimeMode: draft.runtimeMode,
      };

      if (draft.accessToken.trim()) {
        body.accessToken = draft.accessToken.trim();
      }

      if (draft.runtimeMode === "LIVE_BROWSER_TOKEN") {
        body.apiBaseUrl = draft.apiBaseUrl.trim() || "https://app.send.tg";
        body.browserDebugUrl = draft.browserDebugUrl.trim() || undefined;
        body.captureNodeId = draft.captureNodeId.trim() || undefined;
        body.confirmMethodId = draft.confirmMethodId.trim() || undefined;
        body.requestTimeoutMs = Number(draft.requestTimeoutMs) || 8000;
        body.minTakeAmountRub = draft.minTakeAmountRub.trim()
          ? Math.max(0, Number(draft.minTakeAmountRub) || 0)
          : 0;
        body.maxTakeAmountRub = draft.maxTakeAmountRub.trim()
          ? Math.max(0, Number(draft.maxTakeAmountRub) || 0)
          : undefined;
      }

      const response = await fetch(buildConnectionUrl(`/api/source-connections/${id}`), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error((payload as { error?: string }).error || "Не удалось обновить подключение");
      }
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["source-connections"] });
      setEditingId("");
      setEditDraft(null);
      setActionError("");
      setActionMessage("Подключение обновлено.");
    },
  });

  const deleteConnection = useMutation({
    mutationFn: async (id: string) => {
      const response = await fetch(buildConnectionUrl(`/api/source-connections/${id}`), {
        method: "DELETE",
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error((payload as { error?: string }).error || "Не удалось удалить подключение");
      }
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["source-connections"] });
      setEditingId("");
      setEditDraft(null);
      setActionError("");
      setActionMessage("Подключение удалено.");
    },
  });

  function openEditor(connection: SourceConnection) {
    setEditingId(connection.id);
    setEditDraft(toConnectionDraft(connection));
    setActionError("");
    setActionMessage("");
  }

  function closeEditor() {
    setEditingId("");
    setEditDraft(null);
  }

  async function handleDelete(connection: SourceConnection) {
    const confirmed = window.confirm(`Удалить подключение "${connection.title}"?`);
    if (!confirmed) return;
    setActionError("");
    setActionMessage("");
    try {
      await deleteConnection.mutateAsync(connection.id);
    } catch (error) {
      setActionError(getErrorText(error));
    }
  }

  async function handleAction(id: string, path: "start" | "stop" | "test") {
    const url = buildConnectionUrl(`/api/source-connections/${id}/${path}`);

    setActionId(`${id}:${path}`);
    setActionError("");
    setActionMessage("");

    try {
      const response = await fetch(url, { method: "POST" });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error((payload as { error?: string }).error || "Не удалось выполнить действие");
      }
      if ((payload as { ok?: boolean }).ok === false) {
        throw new Error((payload as { error?: string }).error || "Проверка подключения не прошла");
      }

      queryClient.invalidateQueries({ queryKey: ["source-connections"] });
      setActionMessage(
        path === "test"
          ? ((payload as { message?: string }).message || "Проверка прошла. Посмотрите на статус подключения ниже.")
          : path === "start"
            ? "Подключение запущено и готово к работе."
            : "Подключение остановлено.",
      );
    } catch (error) {
      setActionError(getErrorText(error));
    } finally {
      setActionId("");
    }
  }

  const list = isAdmin && !adminWorkspaceId ? [] : connections;
  const activeCount = list.filter((item) => ["CONNECTED", "DEGRADED"].includes(item.status)).length;
  const warningCount = list.filter((item) => item.status === "DEGRADED").length;
  const stoppedCount = list.filter((item) => ["STOPPED", "DISCONNECTED"].includes(item.status)).length;

  return (
    <div className="space-y-6 page-enter">
      <PageHeader
        eyebrow="Подключения"
        title="CryptoBot и источники данных"
        description="Добавляйте токены, проверяйте их перед запуском и держите под контролем состояние каждого подключения."
      />

      {isWorker ? (
        <div className="rounded-[22px] border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-800">
          Вы видите и редактируете только свои подключения и свои `access_token`.
        </div>
      ) : null}

      {(!isAdmin || adminWorkspaceId) ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Всего подключений" value={formatNumber(list.length)} hint="Во всех состояниях" tone="neutral" />
          <StatCard label="Активны" value={formatNumber(activeCount)} hint="CONNECTED и DEGRADED" tone="success" />
          <StatCard label="Требуют внимания" value={formatNumber(warningCount)} hint="Подключения в состоянии DEGRADED" tone="warning" />
          <StatCard label="Остановлены" value={formatNumber(stoppedCount)} hint="STOPPED и DISCONNECTED" tone="brand" />
        </div>
      ) : null}

      {isAdmin ? (
        <SectionCard
          title="Выбор воркспейса"
          description="Суперадмин может управлять подключениями конкретного воркспейса. Сначала выберите нужную команду."
        >
          <div className="grid gap-4 md:grid-cols-[minmax(0,320px)_1fr] md:items-end">
            <label className="space-y-2">
              <span className="text-sm font-medium text-slate-700">Воркспейс</span>
              <select
                value={adminWorkspaceId}
                onChange={(event) => setAdminWorkspaceId(event.target.value)}
                className="app-select"
              >
                <option value="">Выберите воркспейс</option>
                {workspaces.map((workspace) => (
                  <option key={workspace.id} value={workspace.id}>
                    {workspace.title} ({workspace.slug})
                  </option>
                ))}
              </select>
            </label>
            <div className="rounded-[24px] bg-slate-50 p-4 text-sm text-slate-600">
              {selectedWorkspace
                ? `Сейчас вы управляете подключениями воркспейса ${selectedWorkspace.title}. Все действия ниже будут применяться только к нему.`
                : "После выбора воркспейса ниже появится форма создания подключения и список текущих источников."}
            </div>
          </div>
        </SectionCard>
      ) : null}

      {actionMessage ? (
        <div className="rounded-[22px] border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          {actionMessage}
        </div>
      ) : null}

      {actionError ? (
        <div className="rounded-[22px] border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {actionError}
        </div>
      ) : null}

      {createConnection.isError ? (
        <div className="rounded-[22px] border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {getErrorText(createConnection.error)}
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[0.9fr_1.1fr]">
        <SectionCard
          title="Как получить токен"
          description="Короткая памятка, чтобы новый оператор не терялся в шагах и мог быстро добавить источник."
          className="h-full"
        >
          <div className="space-y-3 text-sm leading-7 text-slate-600">
            <p>1. Откройте `app.send.tg` в браузере и авторизуйтесь в P2C.</p>
            <p>2. Откройте DevTools (`F12`) и перейдите во вкладку `Network`.</p>
            <p>3. Найдите запросы к `internal/v1/p2c/*` и возьмите рабочий `access_token` из cookie браузера.</p>
            <p>4. Для самого надежного live-захвата откройте браузер с `--remote-debugging-port=9222` и укажите `Browser debug URL`, например `http://127.0.0.1:9222`.</p>
            <p>5. Если будете включать live-режим, укажите `confirmMethodId` для подтверждения оплаты из вашего платежного профиля.</p>
            <p>6. Вставьте токен в форму справа, проверьте подключение и только после этого запускайте его.</p>
          </div>
        </SectionCard>

        <SectionCard
          title="Добавить подключение"
          description="Создайте новое подключение, если нужно принять поток из еще одного источника или заменить токен."
          className="h-full"
        >
          {isAdmin && !adminWorkspaceId ? (
            <EmptyState
              title="Сначала выберите воркспейс"
              description="Для суперадмина создание подключения доступно только после выбора команды, к которой оно будет привязано."
            />
          ) : (
            <div className="space-y-4">
              <label className="space-y-2">
                <span className="text-sm font-medium text-slate-700">Название подключения</span>
                <input
                  value={newTitle}
                  onChange={(event) => setNewTitle(event.target.value)}
                  placeholder="Например, Основной CryptoBot"
                  autoComplete="off"
                  className="app-input"
                />
              </label>

              <label className="space-y-2">
                <span className="text-sm font-medium text-slate-700">Режим подключения</span>
                <select
                  value={newRuntimeMode}
                  onChange={(event) => setNewRuntimeMode(event.target.value as "MOCK" | "LIVE_BROWSER_TOKEN")}
                  className="app-select"
                >
                  <option value="LIVE_BROWSER_TOKEN">Live access token</option>
                  <option value="MOCK">Mock / локальный поток</option>
                </select>
              </label>

              <label className="space-y-2">
                <span className="text-sm font-medium text-slate-700">Access token</span>
                <input
                  type="password"
                  value={newToken}
                  onChange={(event) => setNewToken(event.target.value)}
                  placeholder={newRuntimeMode === "LIVE_BROWSER_TOKEN" ? "Токен из cookie access_token" : "Можно оставить пустым для mock-режима"}
                  autoComplete="new-password"
                  className="app-input"
                />
              </label>

              {newRuntimeMode === "LIVE_BROWSER_TOKEN" ? (
                <>
                  <label className="space-y-2">
                    <span className="text-sm font-medium text-slate-700">Base URL</span>
                    <input
                      value={newApiBaseUrl}
                      onChange={(event) => setNewApiBaseUrl(event.target.value)}
                      placeholder="https://app.send.tg"
                      autoComplete="off"
                      className="app-input"
                    />
                  </label>

                  <div className="grid gap-4 md:grid-cols-2">
                    <label className="space-y-2">
                      <span className="text-sm font-medium text-slate-700">Confirm method ID</span>
                      <input
                        value={newConfirmMethodId}
                        onChange={(event) => setNewConfirmMethodId(event.target.value)}
                        placeholder="Например, 69c239452dc1ebad6c0d4b31"
                        autoComplete="off"
                        className="app-input"
                      />
                    </label>

                    <label className="space-y-2">
                      <span className="text-sm font-medium text-slate-700">Таймаут запроса, мс</span>
                      <input
                        type="number"
                        min={1000}
                        max={30000}
                        step={500}
                        value={newRequestTimeoutMs}
                        onChange={(event) => setNewRequestTimeoutMs(event.target.value)}
                        autoComplete="off"
                        className="app-input"
                      />
                    </label>
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    <label className="space-y-2">
                      <span className="text-sm font-medium text-slate-700">Минимальная сумма заявки, RUB</span>
                      <input
                        type="number"
                        min={0}
                        max={1000000}
                        step={1}
                        value={newMinTakeAmountRub}
                        onChange={(event) => setNewMinTakeAmountRub(event.target.value)}
                        autoComplete="off"
                        className="app-input"
                      />
                    </label>

                    <label className="space-y-2">
                      <span className="text-sm font-medium text-slate-700">Максимальная сумма заявки, RUB</span>
                      <input
                        type="number"
                        min={0}
                        max={1000000}
                        step={1}
                        value={newMaxTakeAmountRub}
                        onChange={(event) => setNewMaxTakeAmountRub(event.target.value)}
                        placeholder="Пусто = без верхней границы"
                        autoComplete="off"
                        className="app-input"
                      />
                    </label>
                  </div>

                  <div className="rounded-[20px] border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm leading-6 text-emerald-800">
                    Рабочий live-режим использует browser-context fetch: воркер сам поднимет Playwright browser либо подключится к уже открытому браузеру через `browserDebugUrl`. `confirmMethodId` и диапазон суммы обязательны, а `Capture node ID` нужен только для привязки к конкретному attached browser.
                  </div>

                  <details className="rounded-[20px] border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
                    <summary className="cursor-pointer font-medium text-slate-900">Attached browser — опционально для уже открытого живого контекста</summary>
                    <div className="mt-4 grid gap-4 md:grid-cols-2">
                      <label className="space-y-2">
                        <span className="text-sm font-medium text-slate-700">Browser debug URL</span>
                        <input
                          value={newBrowserDebugUrl}
                          onChange={(event) => setNewBrowserDebugUrl(event.target.value)}
                          placeholder="Например, http://127.0.0.1:9222"
                          autoComplete="off"
                          className="app-input"
                        />
                      </label>

                      <label className="space-y-2">
                        <span className="text-sm font-medium text-slate-700">Capture node ID</span>
                        <input
                          value={newCaptureNodeId}
                          onChange={(event) => setNewCaptureNodeId(event.target.value)}
                          placeholder="Например, damir-pc"
                          autoComplete="off"
                          className="app-input"
                        />
                      </label>
                    </div>
                  </details>
                </>
              ) : (
                <div className="rounded-[20px] border border-cyan-200 bg-cyan-50 px-4 py-3 text-sm leading-6 text-cyan-800">
                  Mock-режим нужен для локальной отладки панели без живого токена. Если поле токена пустое, система сгенерирует локальный placeholder автоматически.
                </div>
              )}

              <button
                type="button"
                onClick={() => createConnection.mutate()}
                disabled={
                  createConnection.isPending ||
                  (isAdmin && !adminWorkspaceId) ||
                  (newRuntimeMode === "LIVE_BROWSER_TOKEN" && !newToken.trim())
                }
                className="app-button-primary"
              >
                Добавить подключение
              </button>
            </div>
          )}
        </SectionCard>
      </div>

      <SectionCard
        title="Список подключений"
        description="Ниже видно маскированный токен, актуальный статус и быстрые действия для каждого источника."
      >
        {isAdmin && !adminWorkspaceId ? (
          <EmptyState
            title="Воркспейс не выбран"
            description="Выберите воркспейс выше, чтобы увидеть его подключения и управлять ими."
          />
        ) : isLoading ? (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 3 }).map((_, index) => (
              <div key={index} className="app-card h-60 animate-pulse bg-white/60" />
            ))}
          </div>
        ) : list.length === 0 ? (
          <EmptyState
            title="Подключений пока нет"
            description="Добавьте первый токен через форму выше. После этого источник можно протестировать и запустить в один клик."
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {list.map((connection) => {
              const busy = actionId.startsWith(connection.id);
              const currentDraft = editingId === connection.id ? editDraft : null;
              const isEditing = currentDraft !== null;
              const saveBusy = updateConnection.isPending && editingId === connection.id;
              const removeBusy = deleteConnection.isPending && editingId === connection.id;
              return (
                <div key={connection.id} className="app-card p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">
                        <span>{connection.syncMode}</span>
                        <span>{connection.runtimeMode === "LIVE_BROWSER_TOKEN" ? "LIVE TOKEN" : "MOCK"}</span>
                      </div>
                      <h3 className="font-display mt-3 text-2xl font-semibold text-slate-950">
                        {connection.title}
                      </h3>
                    </div>
                    <StatusBadge tone={getConnectionTone(connection.status)}>
                      {getConnectionLabel(connection.status)}
                    </StatusBadge>
                  </div>

                  <div className="mt-4 rounded-[20px] bg-slate-50 px-4 py-3 font-mono text-xs text-slate-600">
                    {connection.accessTokenMasked}
                  </div>

                  <dl className="mt-5 grid gap-3 text-sm text-slate-600 sm:grid-cols-2">
                    <div>
                      <dt className="font-medium text-slate-500">ID</dt>
                      <dd className="mt-1 text-slate-900">{formatShortId(connection.id)}</dd>
                    </div>
                    <div>
                      <dt className="font-medium text-slate-500">Владелец</dt>
                      <dd className="mt-1 text-slate-900">
                        {connection.ownerUserName || connection.ownerUserEmail || "Общее подключение"}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-medium text-slate-500">Активность</dt>
                      <dd className="mt-1 text-slate-900">{connection.isActive ? "Включено" : "Выключено"}</dd>
                    </div>
                    <div>
                      <dt className="font-medium text-slate-500">Создано</dt>
                      <dd className="mt-1 text-slate-900">{formatDateTime(connection.createdAt)}</dd>
                    </div>
                    <div>
                      <dt className="font-medium text-slate-500">Последняя синхронизация</dt>
                      <dd className="mt-1 text-slate-900">{formatDateTime(connection.lastSyncedAt)}</dd>
                    </div>
                    <div>
                      <dt className="font-medium text-slate-500">Base URL</dt>
                      <dd className="mt-1 text-slate-900">{connection.apiBaseUrl || "Mock runtime"}</dd>
                    </div>
                    <div>
                      <dt className="font-medium text-slate-500">Browser debug URL</dt>
                          <dd className="mt-1 text-slate-900">{connection.browserDebugUrl || "Не используется"}</dd>
                    </div>
                    <div>
                      <dt className="font-medium text-slate-500">Capture node</dt>
                          <dd className="mt-1 text-slate-900">{connection.captureNodeId || "Не используется"}</dd>
                    </div>
                    <div>
                      <dt className="font-medium text-slate-500">Confirm method</dt>
                      <dd className="mt-1 text-slate-900">{connection.confirmMethodId || "Не задан"}</dd>
                    </div>
                    <div>
                      <dt className="font-medium text-slate-500">Минимальная сумма</dt>
                      <dd className="mt-1 text-slate-900">
                        {connection.minTakeAmountRub != null ? `${connection.minTakeAmountRub} RUB` : "Без фильтра"}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-medium text-slate-500">Максимальная сумма</dt>
                      <dd className="mt-1 text-slate-900">
                        {connection.maxTakeAmountRub != null ? `${connection.maxTakeAmountRub} RUB` : "Без лимита"}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-medium text-slate-500">Последняя проверка</dt>
                      <dd className="mt-1 text-slate-900">{formatDateTime(connection.tokenLastValidatedAt)}</dd>
                    </div>
                    <div>
                      <dt className="font-medium text-slate-500">HTTP / ошибка</dt>
                      <dd className="mt-1 text-slate-900">
                        {connection.lastHttpStatus || connection.lastErrorKind
                          ? `${connection.lastHttpStatus ?? "-"} ${connection.lastErrorKind ?? ""}`.trim()
                          : "Нет данных"}
                      </dd>
                    </div>
                  </dl>

                  {connection.lastErrorMessage ? (
                    <div className="mt-4 rounded-[18px] border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-800">
                      {connection.lastErrorMessage}
                    </div>
                  ) : null}

                  <div className="mt-6 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handleAction(connection.id, "test")}
                      disabled={busy || saveBusy || removeBusy}
                      className="app-button-secondary"
                    >
                      Проверить
                    </button>
                    {connection.status === "CONNECTED" || connection.status === "DEGRADED" ? (
                      <button
                        type="button"
                        onClick={() => handleAction(connection.id, "stop")}
                        disabled={busy || saveBusy || removeBusy}
                        className="app-button-ghost"
                      >
                        Остановить
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleAction(connection.id, "start")}
                        disabled={busy || saveBusy || removeBusy}
                        className="app-button-primary"
                      >
                        Запустить
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => (isEditing ? closeEditor() : openEditor(connection))}
                      disabled={busy || saveBusy || removeBusy}
                      className="app-button-secondary"
                    >
                      {isEditing ? "Свернуть" : "Редактировать"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(connection)}
                      disabled={busy || saveBusy || removeBusy}
                      className="app-button-ghost"
                    >
                      Удалить
                    </button>
                  </div>

                  {currentDraft ? (
                    <div className="mt-5 space-y-4 rounded-[22px] border border-slate-200 bg-slate-50 p-4">
                      <label className="space-y-2">
                        <span className="text-sm font-medium text-slate-700">Название подключения</span>
                        <input
                          value={currentDraft.title}
                          onChange={(event) =>
                            setEditDraft((current) =>
                              current ? { ...current, title: event.target.value } : current,
                            )
                          }
                          autoComplete="off"
                          className="app-input"
                        />
                      </label>

                      <label className="space-y-2">
                        <span className="text-sm font-medium text-slate-700">Режим подключения</span>
                        <select
                          value={currentDraft.runtimeMode}
                          onChange={(event) =>
                            setEditDraft((current) =>
                              current
                                ? {
                                    ...current,
                                    runtimeMode: event.target.value as "MOCK" | "LIVE_BROWSER_TOKEN",
                                  }
                                : current,
                            )
                          }
                          className="app-select"
                        >
                          <option value="LIVE_BROWSER_TOKEN">Live access token</option>
                          <option value="MOCK">Mock / локальный поток</option>
                        </select>
                      </label>

                      <label className="space-y-2">
                        <span className="text-sm font-medium text-slate-700">Новый access token</span>
                        <input
                          type="password"
                          value={currentDraft.accessToken}
                          onChange={(event) =>
                            setEditDraft((current) =>
                              current ? { ...current, accessToken: event.target.value } : current,
                            )
                          }
                          placeholder="Оставьте пустым, чтобы не менять текущий токен"
                          autoComplete="new-password"
                          className="app-input"
                        />
                      </label>

                      {currentDraft.runtimeMode === "LIVE_BROWSER_TOKEN" ? (
                        <>
                          <label className="space-y-2">
                            <span className="text-sm font-medium text-slate-700">Base URL</span>
                            <input
                              value={currentDraft.apiBaseUrl}
                              onChange={(event) =>
                                setEditDraft((current) =>
                                  current ? { ...current, apiBaseUrl: event.target.value } : current,
                                )
                              }
                              autoComplete="off"
                              className="app-input"
                            />
                          </label>

                          <div className="grid gap-4 md:grid-cols-2">
                            <label className="space-y-2">
                              <span className="text-sm font-medium text-slate-700">Confirm method ID</span>
                              <input
                                value={currentDraft.confirmMethodId}
                                onChange={(event) =>
                                  setEditDraft((current) =>
                                    current ? { ...current, confirmMethodId: event.target.value } : current,
                                  )
                                }
                                autoComplete="off"
                                className="app-input"
                              />
                            </label>

                            <label className="space-y-2">
                              <span className="text-sm font-medium text-slate-700">Таймаут запроса, мс</span>
                              <input
                                type="number"
                                min={1000}
                                max={30000}
                                step={500}
                                value={currentDraft.requestTimeoutMs}
                                onChange={(event) =>
                                  setEditDraft((current) =>
                                    current ? { ...current, requestTimeoutMs: event.target.value } : current,
                                  )
                                }
                                autoComplete="off"
                                className="app-input"
                              />
                            </label>
                          </div>

                          <div className="grid gap-4 md:grid-cols-2">
                            <label className="space-y-2">
                              <span className="text-sm font-medium text-slate-700">Минимальная сумма, RUB</span>
                              <input
                                type="number"
                                min={0}
                                max={1000000}
                                step={1}
                                value={currentDraft.minTakeAmountRub}
                                onChange={(event) =>
                                  setEditDraft((current) =>
                                    current ? { ...current, minTakeAmountRub: event.target.value } : current,
                                  )
                                }
                                autoComplete="off"
                                className="app-input"
                              />
                            </label>

                            <label className="space-y-2">
                              <span className="text-sm font-medium text-slate-700">Максимальная сумма, RUB</span>
                              <input
                                type="number"
                                min={0}
                                max={1000000}
                                step={1}
                                value={currentDraft.maxTakeAmountRub}
                                onChange={(event) =>
                                  setEditDraft((current) =>
                                    current ? { ...current, maxTakeAmountRub: event.target.value } : current,
                                  )
                                }
                                placeholder="Пусто = без верхней границы"
                                autoComplete="off"
                                className="app-input"
                              />
                            </label>
                          </div>
                          <details className="rounded-[18px] border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
                            <summary className="cursor-pointer font-medium text-slate-900">Attached browser (optional)</summary>
                            <div className="mt-4 grid gap-4 md:grid-cols-2">
                              <label className="space-y-2">
                                <span className="text-sm font-medium text-slate-700">Browser debug URL</span>
                                <input
                                  value={currentDraft.browserDebugUrl}
                                  onChange={(event) =>
                                    setEditDraft((current) =>
                                      current ? { ...current, browserDebugUrl: event.target.value } : current,
                                    )
                                  }
                                  placeholder="Например, http://127.0.0.1:9222"
                                  autoComplete="off"
                                  className="app-input"
                                />
                              </label>

                              <label className="space-y-2">
                                <span className="text-sm font-medium text-slate-700">Capture node ID</span>
                                <input
                                  value={currentDraft.captureNodeId}
                                  onChange={(event) =>
                                    setEditDraft((current) =>
                                      current ? { ...current, captureNodeId: event.target.value } : current,
                                    )
                                  }
                                  placeholder="Например, damir-pc"
                                  autoComplete="off"
                                  className="app-input"
                                />
                              </label>
                            </div>
                          </details>
                        </>
                      ) : (
                        <div className="rounded-[18px] border border-cyan-200 bg-cyan-50 px-4 py-3 text-sm text-cyan-800">
                          Для mock-режима live-поля не используются.
                        </div>
                      )}

                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            if (!currentDraft) return;
                            setActionError("");
                            setActionMessage("");
                            try {
                              await updateConnection.mutateAsync({ id: connection.id, draft: currentDraft });
                            } catch (error) {
                              setActionError(getErrorText(error));
                            }
                          }}
                          disabled={saveBusy || removeBusy || busy}
                          className="app-button-primary"
                        >
                          Сохранить
                        </button>
                        <button
                          type="button"
                          onClick={closeEditor}
                          disabled={saveBusy || removeBusy}
                          className="app-button-ghost"
                        >
                          Отмена
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>
    </div>
  );
}

function getConnectionLabel(status: string): string {
  switch (status) {
    case "CONNECTED":
      return "Работает";
    case "DEGRADED":
      return "Есть проблемы";
    case "STOPPED":
      return "Остановлено";
    case "DISCONNECTED":
      return "Не запущено";
    default:
      return status;
  }
}

function getConnectionTone(status: string): Tone {
  switch (status) {
    case "CONNECTED":
      return "success";
    case "DEGRADED":
      return "warning";
    case "STOPPED":
      return "info";
    default:
      return "neutral";
  }
}
