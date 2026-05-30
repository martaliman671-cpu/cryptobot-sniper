import type { ReactNode } from "react";

export type Tone = "neutral" | "brand" | "success" | "warning" | "danger" | "info";

export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(" ");
}

export function getErrorText(
  error: unknown,
  fallback: string = "Не удалось выполнить действие",
): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return fallback;
}

const badgeToneClasses: Record<Tone, string> = {
  neutral: "border-slate-200 bg-slate-100 text-slate-700",
  brand: "border-cyan-200 bg-cyan-50 text-cyan-700",
  success: "border-emerald-200 bg-emerald-50 text-emerald-700",
  warning: "border-amber-200 bg-amber-50 text-amber-700",
  danger: "border-rose-200 bg-rose-50 text-rose-700",
  info: "border-indigo-200 bg-indigo-50 text-indigo-700",
};

const statToneClasses: Record<Tone, string> = {
  neutral: "from-slate-950 via-slate-800 to-slate-600",
  brand: "from-cyan-500 via-sky-500 to-teal-400",
  success: "from-emerald-500 via-teal-500 to-cyan-400",
  warning: "from-amber-500 via-orange-400 to-yellow-300",
  danger: "from-rose-500 via-orange-500 to-amber-300",
  info: "from-indigo-500 via-sky-500 to-cyan-300",
};

type StatusBadgeProps = {
  children: ReactNode;
  tone?: Tone;
  size?: "sm" | "md";
  className?: string;
};

export function StatusBadge({
  children,
  tone = "neutral",
  size = "md",
  className,
}: StatusBadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border font-semibold",
        size === "sm" ? "px-2.5 py-1 text-[11px]" : "px-3 py-1.5 text-xs",
        badgeToneClasses[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

type PageHeaderProps = {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
  className?: string;
};

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  className,
}: PageHeaderProps) {
  return (
    <div
      className={cn(
        "flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between",
        className,
      )}
    >
      <div className="max-w-3xl">
        {eyebrow ? <div className="app-kicker">{eyebrow}</div> : null}
        <h1 className="font-display mt-4 text-3xl font-semibold tracking-tight text-slate-950 md:text-4xl">
          {title}
        </h1>
        {description ? (
          <p className="mt-3 text-sm leading-7 text-slate-600 md:text-base">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-3">{actions}</div> : null}
    </div>
  );
}

type SectionCardProps = {
  title?: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
};

export function SectionCard({
  title,
  description,
  actions,
  children,
  className,
}: SectionCardProps) {
  return (
    <section className={cn("app-card p-5 md:p-6", className)}>
      {title || description || actions ? (
        <div className="mb-5 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div>
            {title ? (
              <h2 className="font-display text-xl font-semibold text-slate-950 md:text-2xl">
                {title}
              </h2>
            ) : null}
            {description ? <p className="mt-2 text-sm text-slate-500">{description}</p> : null}
          </div>
          {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

type StatCardProps = {
  label: string;
  value: string;
  hint?: string;
  tone?: Tone;
  className?: string;
};

export function StatCard({
  label,
  value,
  hint,
  tone = "neutral",
  className,
}: StatCardProps) {
  return (
    <div className={cn("app-card relative overflow-hidden p-5", className)}>
      <div className={cn("absolute inset-x-0 top-0 h-1 bg-gradient-to-r", statToneClasses[tone])} />
      <div className="text-sm font-medium text-slate-500">{label}</div>
      <div className="mt-4 flex items-end justify-between gap-4">
        <div className="font-display text-3xl font-semibold leading-none text-slate-950">
          {value}
        </div>
        {hint ? <div className="max-w-[11rem] text-right text-xs leading-5 text-slate-500">{hint}</div> : null}
      </div>
    </div>
  );
}

type EmptyStateProps = {
  title: string;
  description: string;
  action?: ReactNode;
  className?: string;
};

export function EmptyState({
  title,
  description,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "rounded-[24px] border border-dashed border-slate-300 bg-slate-50/80 px-6 py-10 text-center",
        className,
      )}
    >
      <h3 className="font-display text-xl font-semibold text-slate-900">{title}</h3>
      <p className="mx-auto mt-3 max-w-md text-sm leading-6 text-slate-500">{description}</p>
      {action ? <div className="mt-5 flex justify-center">{action}</div> : null}
    </div>
  );
}
