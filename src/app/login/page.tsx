"use client";

import { Suspense, useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";

function LoginForm() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const router = useRouter();
  const searchParams = useSearchParams();
  const callbackUrl = searchParams.get("callbackUrl") || "/";

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setLoading(true);

    const response = await signIn("credentials", {
      email,
      password,
      redirect: false,
    });

    setLoading(false);

    if (response?.error) {
      setError("Неверный email или пароль");
      return;
    }

    const sessionResponse = await fetch("/api/auth/session");
    const session = await sessionResponse.json();
    const role = session?.user?.role;

    if (role === "SUPER_ADMIN") {
      router.push("/admin");
    } else {
      router.push(callbackUrl || "/");
    }

    router.refresh();
  }

  return (
    <div className="relative overflow-hidden px-4 py-8 md:px-6 md:py-10">
      <div className="pointer-events-none absolute left-[-8%] top-10 h-72 w-72 rounded-full bg-cyan-400/20 blur-3xl" />
      <div className="pointer-events-none absolute bottom-0 right-[-10%] h-80 w-80 rounded-full bg-emerald-300/20 blur-3xl" />

      <div className="mx-auto grid min-h-[calc(100vh-4rem)] max-w-6xl items-center gap-6 lg:grid-cols-[1.05fr_0.95fr]">
        <section className="app-shell hidden p-10 lg:block">
          <div className="app-kicker">Order Panel</div>
          <h1 className="font-display mt-6 max-w-xl text-5xl font-semibold leading-tight text-slate-950">
            Панель, в которой легко работать с потоком заявок.
          </h1>
          <p className="mt-6 max-w-2xl text-base leading-8 text-slate-600">
            Новый интерфейс помогает быстрее ориентироваться в очереди QR, отслеживать статусы подключений и не теряться в аналитике и логах.
          </p>

          <div className="mt-10 grid gap-4 sm:grid-cols-3">
            <div className="app-card p-5">
              <div className="text-sm font-medium text-slate-500">Очередь</div>
              <div className="font-display mt-3 text-2xl font-semibold text-slate-950">Четко</div>
              <p className="mt-2 text-sm text-slate-500">Карточки заявок теперь читаются с первого взгляда.</p>
            </div>
            <div className="app-card p-5">
              <div className="text-sm font-medium text-slate-500">Подключения</div>
              <div className="font-display mt-3 text-2xl font-semibold text-slate-950">Под контролем</div>
              <p className="mt-2 text-sm text-slate-500">Запуск, проверка и статус источников собраны в одном разделе.</p>
            </div>
            <div className="app-card p-5">
              <div className="text-sm font-medium text-slate-500">Аналитика</div>
              <div className="font-display mt-3 text-2xl font-semibold text-slate-950">По делу</div>
              <p className="mt-2 text-sm text-slate-500">Графики и таблицы показывают тренд без лишнего шума.</p>
            </div>
          </div>

          <div className="mt-8 rounded-[26px] bg-slate-950 p-6 text-white">
            <div className="text-xs uppercase tracking-[0.22em] text-slate-400">Что внутри</div>
            <ul className="mt-4 space-y-3 text-sm leading-7 text-slate-300">
              <li>Единая рабочая зона для операторов и администратора.</li>
              <li>Понятные статусы, акценты и быстрые действия по заявкам.</li>
              <li>Современная навигация без визуального шума и перегруза.</li>
            </ul>
          </div>
        </section>

        <section className="app-shell p-6 md:p-8 lg:p-10">
          <div className="app-kicker">Вход</div>
          <h2 className="font-display mt-5 text-3xl font-semibold text-slate-950 md:text-4xl">
            Войдите в рабочую панель
          </h2>
          <p className="mt-3 text-sm leading-7 text-slate-600 md:text-base">
            После входа вы попадете в актуальный раздел своей роли: оператору откроется рабочий дашборд, администратору - панель управления командами.
          </p>

          <form onSubmit={handleSubmit} className="mt-8 space-y-4">
            <label className="space-y-2">
              <span className="text-sm font-medium text-slate-700">Email</span>
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
                autoComplete="email"
                className="app-input"
                placeholder="name@example.com"
              />
            </label>

            <label className="space-y-2">
              <span className="text-sm font-medium text-slate-700">Пароль</span>
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
                autoComplete="current-password"
                className="app-input"
                placeholder="Введите пароль"
              />
            </label>

            {error ? (
              <div className="rounded-[20px] border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                {error}
              </div>
            ) : null}

            <button type="submit" disabled={loading} className="app-button-primary w-full">
              {loading ? "Входим..." : "Войти"}
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center px-4 py-10">
          <div className="app-shell px-6 py-5 text-sm text-slate-600">Подготавливаем форму входа...</div>
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
