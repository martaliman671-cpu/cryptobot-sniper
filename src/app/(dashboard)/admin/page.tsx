"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  EmptyState,
  PageHeader,
  SectionCard,
  StatCard,
  StatusBadge,
  getErrorText,
} from "@/components/ui/app-shell";
import {
  formatDateTime,
  formatNumber,
} from "@/lib/formatting";

type Workspace = {
  id: string;
  title: string;
  slug: string;
  isActive: boolean;
  usersCount: number;
  currentSubscription: Subscription | null;
};

type User = {
  id: string;
  email: string;
  name: string;
  role: string;
  isActive: boolean;
  createdAt: string;
};

type CreatedWorkspaceUser = User & {
  workspaceId: string | null;
  accessGranted: boolean;
  accessReason: string;
};

type WorkspaceMemberRole = "TENANT_ADMIN" | "WORKER";

type Subscription = {
  id: string;
  status: "PENDING_PAYMENT" | "ACTIVE" | "EXPIRED" | "CANCELED" | "DISABLED";
  startsAt: string;
  expiresAt: string;
  graceUntil: string | null;
  planCode: string;
  planTitle: string;
};

type Plan = {
  id: string;
  code: string;
  title: string;
  priceAmount: number;
  priceCurrency: string;
  durationDays: number;
  isActive: boolean;
};

function useWorkspaces() {
  return useQuery<Workspace[]>({
    queryKey: ["admin", "workspaces"],
    queryFn: async () => {
      const response = await fetch("/api/admin/workspaces");
      if (!response.ok) throw new Error("Не удалось загрузить воркспейсы");
      return (await response.json()) as Workspace[];
    },
  });
}

function useUsers(workspaceId: string | null) {
  return useQuery<User[]>({
    queryKey: ["admin", "users", workspaceId],
    queryFn: async () => {
      const response = await fetch(`/api/admin/users?workspaceId=${workspaceId}`);
      if (!response.ok) throw new Error("Не удалось загрузить пользователей");
      return (await response.json()) as User[];
    },
    enabled: !!workspaceId,
  });
}

function usePlans() {
  return useQuery<Plan[]>({
    queryKey: ["admin", "plans"],
    queryFn: async () => {
      const response = await fetch("/api/admin/plans");
      if (!response.ok) throw new Error("Не удалось загрузить тарифы");
      return (await response.json()) as Plan[];
    },
  });
}

export default function AdminPage() {
  const queryClient = useQueryClient();
  const { data: workspaces = [], isLoading } = useWorkspaces();
  const { data: plans = [] } = usePlans();
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string | null>(null);
  const { data: users = [], isLoading: usersLoading } = useUsers(selectedWorkspaceId);
  const selectedWorkspace = workspaces.find((workspace) => workspace.id === selectedWorkspaceId) || null;

  const [newWorkspace, setNewWorkspace] = useState({ title: "", slug: "" });
  const [workerForm, setWorkerForm] = useState<{ email: string; name: string; password: string; role: WorkspaceMemberRole }>({
    email: "",
    name: "",
    password: "",
    role: "TENANT_ADMIN",
  });
  const [resetUserId, setResetUserId] = useState<string | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState("");
  const [selectedPlanId, setSelectedPlanId] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  const createWorkspace = useMutation({
    mutationFn: async (payload: { title: string; slug: string }) => {
      const response = await fetch("/api/admin/workspaces", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error((body as { error?: string }).error || "Не удалось создать воркспейс");
      }
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "workspaces"] });
      setNewWorkspace({ title: "", slug: "" });
      setSuccessMessage("Новый воркспейс создан. Для него уже выдан стартовый доступ, можно добавлять админов и воркеров.");
    },
  });

  const createWorker = useMutation({
    mutationFn: async (payload: { email: string; name: string; password: string; workspaceId: string; role: WorkspaceMemberRole }) => {
      const response = await fetch("/api/admin/workers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error((body as { error?: string }).error || "Не удалось добавить сотрудника");
      }
      return (await response.json()) as CreatedWorkspaceUser;
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["admin", "users"] });
      setWorkerForm({ email: "", name: "", password: "", role: "TENANT_ADMIN" });
      setSuccessMessage(
        result.accessGranted
          ? "Пользователь добавлен, и доступ в панель выдан сразу."
          : "Пользователь добавлен, но пока без входа в панель. Сначала активируйте подписку воркспейса, потом включите доступ кнопкой в таблице.",
      );
    },
  });

  const resetPasswordMutation = useMutation({
    mutationFn: async ({ userId, newPassword }: { userId: string; newPassword: string }) => {
      const response = await fetch(`/api/admin/users/${userId}/reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newPassword }),
      });
      if (!response.ok) throw new Error("Не удалось сбросить пароль");
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "users"] });
      setResetUserId(null);
      setResetPasswordValue("");
      setSuccessMessage("Пароль сотрудника обновлен.");
    },
  });

  const toggleUserActiveMutation = useMutation({
    mutationFn: async ({ userId, isActive }: { userId: string; isActive: boolean }) => {
      const response = await fetch(`/api/admin/users/${userId}/toggle-active`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error((body as { error?: string }).error || "Не удалось обновить доступ пользователя");
      }
      return response.json();
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["admin", "users"] });
      setSuccessMessage(
        variables.isActive
          ? "Доступ пользователя снова включен."
          : "Пользователь выключен и больше не сможет войти, пока вы не вернете доступ.",
      );
    },
  });

  const grantSubscriptionMutation = useMutation({
    mutationFn: async (payload: { workspaceId: string; planId: string }) => {
      const response = await fetch("/api/admin/subscriptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error((body as { error?: string }).error || "Не удалось выдать подписку");
      }
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "workspaces"] });
      setSuccessMessage("Подписка выдана или продлена для выбранного воркспейса.");
    },
  });

  const disableSubscriptionMutation = useMutation({
    mutationFn: async (subscriptionId: string) => {
      const response = await fetch(`/api/admin/subscriptions/${subscriptionId}/disable`, {
        method: "POST",
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error((body as { error?: string }).error || "Не удалось отключить подписку");
      }
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "workspaces"] });
      setSuccessMessage("Подписка воркспейса отключена.");
    },
  });

  const activeWorkspaces = workspaces.filter((workspace) => workspace.isActive).length;
  const totalUsers = workspaces.reduce((sum, workspace) => sum + workspace.usersCount, 0);

  const createWorkspaceError = createWorkspace.isError ? getErrorText(createWorkspace.error) : "";
  const createWorkerError = createWorker.isError ? getErrorText(createWorker.error) : "";
  const resetPasswordError = resetPasswordMutation.isError
    ? getErrorText(resetPasswordMutation.error)
    : "";
  const toggleUserError = toggleUserActiveMutation.isError
    ? getErrorText(toggleUserActiveMutation.error)
    : "";
  const grantSubscriptionError = grantSubscriptionMutation.isError
    ? getErrorText(grantSubscriptionMutation.error)
    : "";
  const disableSubscriptionError = disableSubscriptionMutation.isError
    ? getErrorText(disableSubscriptionMutation.error)
    : "";

  const availablePlans = plans.filter((plan) => plan.isActive);
  const selectedPlan = availablePlans.find((plan) => plan.id === selectedPlanId) ?? availablePlans[0] ?? null;

  return (
    <div className="space-y-6 page-enter">
      <PageHeader
        eyebrow="Администрирование"
        title="Воркспейсы и сотрудники"
        description="Управляйте командами, добавляйте новых операторов и быстро сбрасывайте пароли, если доступ к панели потерян."
      />

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Всего воркспейсов" value={formatNumber(workspaces.length)} hint="Созданные команды и проекты" tone="neutral" />
        <StatCard label="Активны" value={formatNumber(activeWorkspaces)} hint="Готовы к работе прямо сейчас" tone="success" />
        <StatCard label="Сотрудников" value={formatNumber(totalUsers)} hint="Во всех воркспейсах суммарно" tone="brand" />
        <StatCard label="В выбранном воркспейсе" value={formatNumber(users.length)} hint={selectedWorkspace ? selectedWorkspace.title : "Выберите воркспейс ниже"} tone="info" />
      </div>

      {successMessage ? (
        <div className="rounded-[22px] border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          {successMessage}
        </div>
      ) : null}

      {createWorkspaceError ? (
        <div className="rounded-[22px] border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {createWorkspaceError}
        </div>
      ) : null}

      {createWorkerError ? (
        <div className="rounded-[22px] border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {createWorkerError}
        </div>
      ) : null}

      {resetPasswordError ? (
        <div className="rounded-[22px] border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {resetPasswordError}
        </div>
      ) : null}

      {toggleUserError ? (
        <div className="rounded-[22px] border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {toggleUserError}
        </div>
      ) : null}

      {grantSubscriptionError ? (
        <div className="rounded-[22px] border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {grantSubscriptionError}
        </div>
      ) : null}

      {disableSubscriptionError ? (
        <div className="rounded-[22px] border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {disableSubscriptionError}
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[1.15fr_0.85fr]">
        <SectionCard
          title="Список воркспейсов"
          description="Выберите команду, чтобы ниже управлять ее сотрудниками и видеть, сколько людей уже подключено."
          className="h-full"
        >
          {isLoading ? (
            <div className="grid gap-4 md:grid-cols-2">
              {Array.from({ length: 4 }).map((_, index) => (
                <div key={index} className="app-card h-40 animate-pulse bg-white/60" />
              ))}
            </div>
          ) : workspaces.length === 0 ? (
            <EmptyState
              title="Воркспейсов еще нет"
              description="Создайте первый воркспейс справа, чтобы распределять подключения и сотрудников по командам."
            />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {workspaces.map((workspace) => {
                const selected = selectedWorkspaceId === workspace.id;
                return (
                  <button
                    key={workspace.id}
                    type="button"
                    onClick={() => setSelectedWorkspaceId(selected ? null : workspace.id)}
                    className={`app-card p-5 text-left transition duration-200 ${selected ? "ring-2 ring-cyan-400" : "hover:-translate-y-1"}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">
                          {workspace.slug}
                        </div>
                        <h3 className="font-display mt-3 text-2xl font-semibold text-slate-950">
                          {workspace.title}
                        </h3>
                      </div>
                      <StatusBadge tone={workspace.isActive ? "success" : "neutral"}>
                        {workspace.isActive ? "Активен" : "Выключен"}
                      </StatusBadge>
                    </div>
                    <div className="mt-5 text-sm text-slate-600">
                      Воркспейс использует {formatNumber(workspace.usersCount)} сотрудников.
                    </div>
                    <div className="mt-4 text-sm font-medium text-slate-900">
                      {selected ? "Сейчас выбран" : "Нажмите, чтобы управлять командой"}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </SectionCard>

        <SectionCard
          title="Создать воркспейс"
          description="Новый воркспейс удобно использовать как отдельную команду, проект или поток заказов."
          className="h-full"
        >
          <div className="space-y-4">
            <label className="space-y-2">
              <span className="text-sm font-medium text-slate-700">Название</span>
              <input
                value={newWorkspace.title}
                onChange={(event) => {
                  const title = event.target.value;
                  setNewWorkspace((current) => ({
                    title,
                    slug: current.slug || slugify(title),
                  }));
                }}
                placeholder="Например, Москва night shift"
                className="app-input"
              />
            </label>

            <label className="space-y-2">
              <span className="text-sm font-medium text-slate-700">Slug</span>
              <input
                value={newWorkspace.slug}
                onChange={(event) => setNewWorkspace((current) => ({ ...current, slug: slugify(event.target.value) }))}
                placeholder="moscow-night-shift"
                className="app-input"
              />
            </label>

            <button
              type="button"
              onClick={() => createWorkspace.mutate(newWorkspace)}
              disabled={!newWorkspace.title || !newWorkspace.slug || createWorkspace.isPending}
              className="app-button-primary"
            >
              Создать воркспейс
            </button>
          </div>
        </SectionCard>
      </div>

      <SectionCard
        title={selectedWorkspace ? `Команда: ${selectedWorkspace.title}` : "Сотрудники воркспейса"}
        description={
          selectedWorkspace
            ? "Добавляйте операторов, следите за ролями и при необходимости сразу сбрасывайте пароли."
            : "Сначала выберите воркспейс выше. После этого появится форма создания сотрудника и его список."
        }
      >
        {!selectedWorkspace ? (
          <EmptyState
            title="Воркспейс не выбран"
            description="Нажмите на карточку воркспейса выше, чтобы управлять его сотрудниками и быстро создавать новые учетные записи."
          />
        ) : (
          <div className="grid gap-4 xl:grid-cols-[0.9fr_1.1fr]">
            <div className="rounded-[24px] bg-slate-50 p-5">
              <h3 className="font-display text-xl font-semibold text-slate-950">Новый сотрудник</h3>
              <p className="mt-2 text-sm text-slate-500">
                Создавайте админа клиента или обычного воркера. При первом входе пароль можно сменить вручную.
              </p>

              <div className="mt-5 space-y-4">
                <label className="space-y-2">
                  <span className="text-sm font-medium text-slate-700">Роль</span>
                  <select
                    value={workerForm.role}
                    onChange={(event) =>
                      setWorkerForm((current) => ({
                        ...current,
                        role: event.target.value as WorkspaceMemberRole,
                      }))
                    }
                    className="app-input"
                  >
                    <option value="TENANT_ADMIN">Админ воркспейса</option>
                    <option value="WORKER">Воркер</option>
                  </select>
                </label>

                <label className="space-y-2">
                  <span className="text-sm font-medium text-slate-700">Email</span>
                  <input
                    type="email"
                    value={workerForm.email}
                    onChange={(event) => setWorkerForm((current) => ({ ...current, email: event.target.value }))}
                    placeholder="operator@example.com"
                    className="app-input"
                  />
                </label>

                <label className="space-y-2">
                  <span className="text-sm font-medium text-slate-700">Имя</span>
                  <input
                    value={workerForm.name}
                    onChange={(event) => setWorkerForm((current) => ({ ...current, name: event.target.value }))}
                    placeholder="Имя оператора"
                    className="app-input"
                  />
                </label>

                <label className="space-y-2">
                  <span className="text-sm font-medium text-slate-700">Пароль</span>
                  <input
                    type="password"
                    value={workerForm.password}
                    onChange={(event) => setWorkerForm((current) => ({ ...current, password: event.target.value }))}
                    placeholder="Минимум 6 символов"
                    className="app-input"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => createWorker.mutate({ ...workerForm, workspaceId: selectedWorkspace.id })}
                  disabled={!workerForm.email || workerForm.password.length < 6 || createWorker.isPending}
                  className="app-button-primary"
                >
                  {workerForm.role === "TENANT_ADMIN" ? "Добавить админа" : "Добавить воркера"}
                </button>
              </div>
            </div>

            <div>
              {usersLoading ? (
                <div className="grid gap-4">
                  {Array.from({ length: 3 }).map((_, index) => (
                    <div key={index} className="app-card h-32 animate-pulse bg-white/60" />
                  ))}
                </div>
              ) : users.length === 0 ? (
                <EmptyState
                  title="Сотрудников пока нет"
                  description="Добавьте первого оператора слева, чтобы он мог войти в панель и начать работу с очередью."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="app-table">
                    <thead>
                      <tr>
                        <th>Сотрудник</th>
                        <th>Роль</th>
                        <th>Статус</th>
                        <th>Создан</th>
                        <th>Действия</th>
                      </tr>
                    </thead>
                    <tbody>
                      {users.map((user) => (
                        <tr key={user.id}>
                          <td>
                            <div className="font-medium text-slate-900">{user.name}</div>
                            <div className="mt-1 text-sm text-slate-500">{user.email}</div>
                          </td>
                          <td>{user.role}</td>
                          <td>
                            <StatusBadge tone={user.isActive ? "success" : "neutral"} size="sm">
                              {user.isActive ? "Активен" : "Выключен"}
                            </StatusBadge>
                          </td>
                          <td>{formatDateTime(user.createdAt)}</td>
                          <td>
                            {resetUserId === user.id ? (
                              <div className="flex flex-wrap items-center gap-2">
                                <input
                                  type="password"
                                  value={resetPasswordValue}
                                  onChange={(event) => setResetPasswordValue(event.target.value)}
                                  placeholder="Новый пароль"
                                  className="app-input min-w-[180px]"
                                />
                                <button
                                  type="button"
                                  onClick={() => resetPasswordMutation.mutate({ userId: user.id, newPassword: resetPasswordValue })}
                                  disabled={resetPasswordValue.length < 6 || resetPasswordMutation.isPending}
                                  className="app-button-primary"
                                >
                                  Сохранить
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setResetUserId(null);
                                    setResetPasswordValue("");
                                  }}
                                  className="app-button-ghost"
                                >
                                  Отмена
                                </button>
                              </div>
                            ) : (
                              <div className="flex flex-wrap gap-2">
                                <button
                                  type="button"
                                  onClick={() => setResetUserId(user.id)}
                                  className="app-button-secondary"
                                >
                                  Сбросить пароль
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    toggleUserActiveMutation.mutate({
                                      userId: user.id,
                                      isActive: !user.isActive,
                                    })
                                  }
                                  disabled={toggleUserActiveMutation.isPending}
                                  className={user.isActive ? "app-button-ghost" : "app-button-primary"}
                                >
                                  {user.isActive ? "Выключить доступ" : "Включить доступ"}
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </SectionCard>

      <SectionCard
        title={selectedWorkspace ? `Подписка: ${selectedWorkspace.title}` : "Подписка воркспейса"}
        description={
          selectedWorkspace
            ? "Выдавайте или отключайте доступ для всего воркспейса. Это основной рычаг для клиента, а отдельных людей можно выключать в таблице сотрудников."
            : "Сначала выберите воркспейс выше, чтобы управлять его подпиской."
        }
      >
        {!selectedWorkspace ? (
          <EmptyState
            title="Воркспейс не выбран"
            description="После выбора команды здесь появятся текущая подписка, тарифы и действия супер-админа."
          />
        ) : (
          <div className="grid gap-4 xl:grid-cols-[0.95fr_1.05fr]">
            <div className="rounded-[24px] bg-slate-50 p-5">
              <h3 className="font-display text-xl font-semibold text-slate-950">Текущий доступ</h3>
              {selectedWorkspace.currentSubscription ? (
                <div className="mt-4 space-y-3 text-sm text-slate-600">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge tone={subscriptionTone(selectedWorkspace.currentSubscription.status)}>
                      {subscriptionLabel(selectedWorkspace.currentSubscription.status)}
                    </StatusBadge>
                    <span className="font-medium text-slate-900">
                      {selectedWorkspace.currentSubscription.planTitle}
                    </span>
                  </div>
                  <div>Старт: {formatDateTime(selectedWorkspace.currentSubscription.startsAt)}</div>
                  <div>Истекает: {formatDateTime(selectedWorkspace.currentSubscription.expiresAt)}</div>
                  {selectedWorkspace.currentSubscription.graceUntil ? (
                    <div>Grace: {formatDateTime(selectedWorkspace.currentSubscription.graceUntil)}</div>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => disableSubscriptionMutation.mutate(selectedWorkspace.currentSubscription!.id)}
                    disabled={disableSubscriptionMutation.isPending}
                    className="app-button-secondary"
                  >
                    Отключить подписку
                  </button>
                </div>
              ) : (
                <EmptyState
                  title="Подписки пока нет"
                  description="Выберите тариф справа и выдайте доступ для этого воркспейса."
                  className="mt-4"
                />
              )}
            </div>

            <div className="rounded-[24px] bg-slate-50 p-5">
              <h3 className="font-display text-xl font-semibold text-slate-950">Выдать или продлить</h3>
              <p className="mt-2 text-sm text-slate-500">
                Выберите тариф. Если доступ уже активен, новый период автоматически продлится от конца текущего.
              </p>

              <div className="mt-5 space-y-4">
                <label className="space-y-2">
                  <span className="text-sm font-medium text-slate-700">Тариф</span>
                  <select
                    value={selectedPlanId || selectedPlan?.id || ""}
                    onChange={(event) => setSelectedPlanId(event.target.value)}
                    className="app-input"
                  >
                    {availablePlans.map((plan) => (
                      <option key={plan.id} value={plan.id}>
                        {plan.title} · {plan.durationDays} дн. · {formatNumber(plan.priceAmount)} {plan.priceCurrency}
                      </option>
                    ))}
                  </select>
                </label>

                {selectedPlan ? (
                  <div className="rounded-[20px] border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
                    Будет выдан тариф <span className="font-medium text-slate-900">{selectedPlan.title}</span> на{" "}
                    <span className="font-medium text-slate-900">{selectedPlan.durationDays} дней</span>.
                  </div>
                ) : null}

                <button
                  type="button"
                  onClick={() =>
                    selectedPlan
                      ? grantSubscriptionMutation.mutate({
                          workspaceId: selectedWorkspace.id,
                          planId: selectedPlan.id,
                        })
                      : undefined
                  }
                  disabled={!selectedPlan || grantSubscriptionMutation.isPending}
                  className="app-button-primary"
                >
                  Выдать подписку
                </button>
              </div>
            </div>
          </div>
        )}
      </SectionCard>
    </div>
  );
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-");
}

function subscriptionLabel(status: Subscription["status"]) {
  if (status === "ACTIVE") return "Активна";
  if (status === "DISABLED") return "Отключена";
  if (status === "EXPIRED") return "Истекла";
  if (status === "CANCELED") return "Отменена";
  return "Ожидает оплаты";
}

function subscriptionTone(status: Subscription["status"]) {
  if (status === "ACTIVE") return "success" as const;
  if (status === "DISABLED" || status === "CANCELED") return "danger" as const;
  if (status === "EXPIRED") return "warning" as const;
  return "info" as const;
}
