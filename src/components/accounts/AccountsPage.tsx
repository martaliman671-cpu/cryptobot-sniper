"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";

function useAccounts() {
  return useQuery({
    queryKey: ["accounts"],
    queryFn: async () => {
      const r = await fetch("/api/accounts");
      if (!r.ok) throw new Error("Failed to fetch accounts");
      return r.json();
    },
  });
}

export function AccountsPage() {
  const { data: accounts = [], isLoading } = useAccounts();

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold text-slate-800">Accounts</h1>
        <Link
          href="/accounts/new"
          className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
          Add account
        </Link>
      </div>
      {isLoading ? (
        <p className="text-slate-500">Загрузка...</p>
      ) : (
        <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
          <table className="min-w-full divide-y divide-slate-200">
            <thead className="bg-slate-50">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase">Title</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase">Telegram</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase">Min / Max</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase">Mode</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase">Active</th>
                <th className="px-4 py-3 text-right text-xs font-medium text-slate-500 uppercase">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {accounts.map((a: { id: string; title: string; telegramUsername: string | null; minAmountFilter: number; maxAmountFilter: number; mode: string; isActive: boolean }) => (
                <tr key={a.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <Link href={`/accounts/${a.id}`} className="font-medium text-blue-600 hover:underline">
                      {a.title}
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{a.telegramUsername ?? "N/A"}</td>
                  <td className="px-4 py-3 text-slate-600">{a.minAmountFilter} / {a.maxAmountFilter}</td>
                  <td className="px-4 py-3">
                    <span className={`inline-flex px-2 py-0.5 text-xs rounded ${
                      a.mode === "STARTED" ? "bg-green-100 text-green-800" :
                      a.mode === "ANALYSIS" ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600"
                    }`}>
                      {a.mode}
                    </span>
                  </td>
                  <td className="px-4 py-3">{a.isActive ? "Yes" : "No"}</td>
                  <td className="px-4 py-3 text-right">
                    <Link href={`/accounts/${a.id}`} className="text-sm text-blue-600 hover:underline mr-2">
                      Edit
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {accounts.length === 0 && (
            <div className="px-4 py-8 text-center text-slate-500">Нет аккаунтов. Добавьте первый.</div>
          )}
        </div>
      )}
    </div>
  );
}
