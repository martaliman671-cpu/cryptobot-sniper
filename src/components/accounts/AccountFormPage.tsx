"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

export function AccountFormPage() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [telegramUsername, setTelegramUsername] = useState("");
  const [minAmountFilter, setMinAmountFilter] = useState(400);
  const [maxAmountFilter, setMaxAmountFilter] = useState(10000);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    const res = await fetch("/api/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: title || "Account",
        accessToken,
        telegramUsername: telegramUsername || undefined,
        minAmountFilter,
        maxAmountFilter,
      }),
    });
    setLoading(false);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error || "Ошибка создания");
      return;
    }
    const account = await res.json();
    router.push(`/accounts/${account.id}`);
    router.refresh();
  }

  return (
    <div className="max-w-lg">
      <div className="flex items-center gap-2 mb-6">
        <Link href="/accounts" className="text-slate-500 hover:text-slate-700">← Accounts</Link>
        <span className="text-slate-400">/</span>
        <span className="font-medium text-slate-800">New account</span>
      </div>
      <form onSubmit={handleSubmit} className="rounded-lg border border-slate-200 bg-white p-6 space-y-4">
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">Title</label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            className="w-full rounded-lg border border-slate-300 px-3 py-2"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">Access Token</label>
          <input
            type="password"
            value={accessToken}
            onChange={(e) => setAccessToken(e.target.value)}
            required
            minLength={50}
            className="w-full rounded-lg border border-slate-300 px-3 py-2"
          />
          <p className="text-xs text-slate-500 mt-1">Base64-like, min 50 characters.</p>
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">Telegram Username (optional)</label>
          <input
            type="text"
            value={telegramUsername}
            onChange={(e) => setTelegramUsername(e.target.value)}
            placeholder="@username"
            maxLength={100}
            className="w-full rounded-lg border border-slate-300 px-3 py-2"
          />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Min Amount</label>
            <input
              type="number"
              value={minAmountFilter}
              onChange={(e) => setMinAmountFilter(Number(e.target.value))}
              min={0}
              className="w-full rounded-lg border border-slate-300 px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Max Amount</label>
            <input
              type="number"
              value={maxAmountFilter}
              onChange={(e) => setMaxAmountFilter(Number(e.target.value))}
              min={0}
              className="w-full rounded-lg border border-slate-300 px-3 py-2"
            />
          </div>
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex gap-2">
          <button
            type="submit"
            disabled={loading}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {loading ? "Создание..." : "Create account"}
          </button>
          <Link href="/accounts" className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
            Cancel
          </Link>
        </div>
      </form>
    </div>
  );
}
