"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useState } from "react";

type Account = {
  id: string;
  title: string;
  accessTokenMasked?: string;
  telegramUsername: string | null;
  minAmountFilter: number;
  maxAmountFilter: number;
  mode: string;
  isActive: boolean;
  _count?: { processingAttempts: number; caughtOrders: number };
};

export function AccountDetailPage({ id }: { id: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const { data: account, isLoading } = useQuery({
    queryKey: ["account", id],
    queryFn: async () => {
      const r = await fetch(`/api/accounts/${id}`);
      if (!r.ok) throw new Error("Failed to fetch");
      return r.json() as Promise<Account>;
    },
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["account", id] });
    queryClient.invalidateQueries({ queryKey: ["accounts"] });
  };
  const start = useMutation({
    mutationFn: () => fetch(`/api/accounts/${id}/start`, { method: "POST" }),
    onSuccess: invalidate,
  });
  const stop = useMutation({
    mutationFn: () => fetch(`/api/accounts/${id}/stop`, { method: "POST" }),
    onSuccess: invalidate,
  });
  const analysis = useMutation({
    mutationFn: () => fetch(`/api/accounts/${id}/analysis`, { method: "POST" }),
    onSuccess: invalidate,
  });

  if (isLoading || !account) {
    return (
      <div className="py-8">
        <p className="text-slate-500">Загрузка...</p>
      </div>
    );
  }

  const isStopped = account.mode === "STOPPED";
  const isAnalysis = account.mode === "ANALYSIS";

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2">
        <Link href="/accounts" className="text-slate-500 hover:text-slate-700">← Accounts</Link>
        <span className="text-slate-400">/</span>
        <span className="font-medium text-slate-800">#{account.id.slice(-6)} {account.title}</span>
      </div>

      <section className="rounded-lg border border-slate-200 bg-white p-4">
        <h2 className="text-lg font-semibold text-slate-800 mb-3">My Account Settings</h2>
        <div className="flex flex-wrap gap-2 mb-4">
          <button
            type="button"
            onClick={() => start.mutate()}
            disabled={account.mode === "STARTED"}
            className="rounded-lg bg-green-600 px-4 py-2 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-50"
          >
            Start
          </button>
          <button
            type="button"
            onClick={() => stop.mutate()}
            disabled={account.mode === "STOPPED"}
            className="rounded-lg bg-amber-500 px-4 py-2 text-sm font-medium text-white hover:bg-amber-600 disabled:opacity-50"
          >
            Stop
          </button>
          <button
            type="button"
            onClick={() => analysis.mutate()}
            disabled={account.mode === "ANALYSIS"}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            Analysis Mode
          </button>
        </div>
        <div className={`rounded-lg px-3 py-2 text-sm ${isStopped ? "bg-amber-50 text-amber-800" : "bg-green-50 text-green-800"}`}>
          <span className="w-2 h-2 rounded-full bg-current inline-block mr-2" />
          {account.mode === "STOPPED" && "Stopped"}
          {account.mode === "ANALYSIS" && "Stopped (Analysis Mode)"}
          {account.mode === "STARTED" && "Running"}
        </div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 mt-4 text-sm">
          <dt className="text-slate-500">Min Amount</dt>
          <dd>{account.minAmountFilter}</dd>
          <dt className="text-slate-500">Max Amount</dt>
          <dd>{account.maxAmountFilter}</dd>
          <dt className="text-slate-500">Token</dt>
          <dd className="font-mono text-slate-600">{account.accessTokenMasked ?? "—"}</dd>
          <dt className="text-slate-500">Telegram</dt>
          <dd>{account.telegramUsername ?? "N/A"}</dd>
        </dl>
        <button
          type="button"
          onClick={() => setAdvancedOpen((o) => !o)}
          className="mt-4 text-sm text-blue-600 hover:underline"
        >
          {advancedOpen ? "Hide" : "Show"} Advanced Settings
        </button>
        {advancedOpen && (
          <div className="mt-4 p-4 rounded-lg bg-slate-50 border border-slate-200">
            <p className="text-sm text-slate-500 mb-2">
              To change token, min/max, or Telegram — use the API PATCH /api/accounts/:id or add an edit form here.
            </p>
            <Link href="/accounts" className="text-sm text-blue-600 hover:underline">Back to accounts list</Link>
          </div>
        )}
      </section>
    </div>
  );
}
