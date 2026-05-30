"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { signOut, useSession } from "next-auth/react";
import { cn, StatusBadge } from "@/components/ui/app-shell";

const workerNav = [
  { href: "/", label: "Обзор", description: "Пульс системы и очередь" },
  { href: "/source-connections", label: "Подключения", description: "Токены, статус и запуск" },
  { href: "/orders", label: "Заявки", description: "Работа с QR и статусами" },
  { href: "/analytics", label: "Аналитика", description: "Доход, конверсия и ошибки" },
  { href: "/logs", label: "Логи", description: "Журнал событий и фильтры" },
];

const adminNav = [
  { href: "/admin", label: "Админка", description: "Воркспейсы и сотрудники" },
  ...workerNav,
];

function isActiveRoute(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

function getRoleLabel(role?: string): string {
  if (role === "SUPER_ADMIN") return "Суперадмин";
  if (role === "TENANT_ADMIN") return "Клиент";
  if (role === "WORKER") return "Оператор";
  return "Пользователь";
}

export function DashboardLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { data: session } = useSession();
  const user = session?.user as
    | { name?: string | null; email?: string | null; role?: string }
    | undefined;
  const role = user?.role;
  const nav = role === "SUPER_ADMIN" ? adminNav : workerNav;
  const currentPage = nav.find((item) => isActiveRoute(pathname, item.href));
  const todayLabel = new Intl.DateTimeFormat("ru-RU", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date());

  return (
    <div className="min-h-screen pb-6 pt-4 md:pt-6">
      <div className="mx-auto grid max-w-[1500px] gap-4 px-4 lg:grid-cols-[280px_minmax(0,1fr)] lg:px-6">
        <aside className="lg:sticky lg:top-6 lg:self-start">
          <div className="app-shell p-5 md:p-6">
            <div className="absolute inset-x-0 top-0 h-28 bg-gradient-to-r from-cyan-400/20 via-transparent to-emerald-400/20" />
            <div className="relative">
              <div className="app-kicker">Order Panel</div>
              <h1 className="font-display mt-5 text-3xl font-semibold text-slate-950">
                Центр управления заявками
              </h1>
              <p className="mt-3 text-sm leading-7 text-slate-600">
                Все ключевые разделы в одном месте: подключения, очередь, аналитика и журнал событий.
              </p>

              <nav className="mt-8 flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible">
                {nav.map(({ href, label, description }) => {
                  const active = isActiveRoute(pathname, href);
                  return (
                    <Link
                      key={href}
                      href={href}
                      className={cn(
                        "group flex min-w-[220px] flex-col rounded-[22px] border px-4 py-4 transition duration-200 lg:min-w-0",
                        active
                          ? "border-slate-950 bg-slate-950 text-white shadow-[0_18px_40px_rgba(15,23,42,0.24)]"
                          : "border-transparent bg-slate-100/70 text-slate-700 hover:border-white hover:bg-white hover:text-slate-950",
                      )}
                    >
                      <span className="text-sm font-semibold">{label}</span>
                      <span
                        className={cn(
                          "mt-1 text-xs leading-5",
                          active ? "text-slate-300" : "text-slate-500",
                        )}
                      >
                        {description}
                      </span>
                    </Link>
                  );
                })}
              </nav>

              <div className="mt-8 rounded-[24px] bg-slate-950 px-5 py-5 text-white shadow-[0_18px_40px_rgba(15,23,42,0.24)]">
                <div className="text-xs uppercase tracking-[0.22em] text-slate-400">Сессия</div>
                <div className="mt-3 text-lg font-semibold text-white">
                  {user?.name || user?.email || "Активный пользователь"}
                </div>
                <div className="mt-1 text-sm text-slate-300">{user?.email || "Локальная сессия"}</div>
                <div className="mt-4 flex flex-wrap gap-2">
                  <StatusBadge tone="brand">{getRoleLabel(role)}</StatusBadge>
                  <StatusBadge tone="success">Онлайн</StatusBadge>
                </div>
              </div>
            </div>
          </div>
        </aside>

        <div className="space-y-4">
          <header className="app-shell flex flex-col gap-4 p-4 md:flex-row md:items-center md:justify-between md:p-5">
            <div>
              <div className="text-sm font-medium uppercase tracking-[0.22em] text-slate-500">
                {todayLabel}
              </div>
              <h2 className="font-display mt-2 text-2xl font-semibold text-slate-950 md:text-3xl">
                {currentPage?.label || "Рабочая панель"}
              </h2>
              <p className="mt-2 text-sm leading-7 text-slate-600">
                {currentPage?.description || "Следите за потоком заказов и быстро принимайте решения."}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => router.refresh()}
                className="app-button-secondary"
              >
                Обновить данные
              </button>
              <button
                type="button"
                onClick={() => signOut({ callbackUrl: "/login" })}
                className="app-button-ghost"
              >
                Выйти
              </button>
            </div>
          </header>

          <main className="space-y-5">{children}</main>
        </div>
      </div>
    </div>
  );
}
