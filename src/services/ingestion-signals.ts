const waiters = new Set<() => void>();
let pendingWake = false;
let lastWakeReason: string | null = null;

export function signalIngestionWake(reason?: string) {
  pendingWake = true;
  if (reason) {
    lastWakeReason = reason;
  }
  for (const resolve of Array.from(waiters)) {
    try {
      resolve();
    } catch {
      // no-op
    }
  }
  waiters.clear();
}

export type IngestionWakeResult =
  | { kind: "signal"; reason: string | null }
  | { kind: "timeout"; reason: null };

export async function waitForIngestionWake(timeoutMs: number): Promise<IngestionWakeResult> {
  if (pendingWake) {
    pendingWake = false;
    const reason = lastWakeReason;
    lastWakeReason = null;
    return { kind: "signal", reason };
  }

  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      waiters.delete(finish);
      clearTimeout(timer);
      resolve();
    };

    const timer = setTimeout(finish, Math.max(0, timeoutMs));
    waiters.add(finish);
  });

  const wokeBySignal = pendingWake;
  pendingWake = false;
  const reason = lastWakeReason;
  lastWakeReason = null;
  return wokeBySignal ? { kind: "signal", reason } : { kind: "timeout", reason: null };
}
