import type { SessionUser } from "@/lib/rbac";

/**
 * Returns workspaceId for dashboard/logs/orders scope.
 * - WORKER: must use their workspaceId (required).
 * - SUPER_ADMIN: may pass undefined for global scope, or a specific workspaceId from query.
 */
export function getWorkspaceScope(user: SessionUser, queryWorkspaceId?: string | null): string | undefined {
  if (user.role === "SUPER_ADMIN") {
    return queryWorkspaceId ?? undefined;
  }
  return user.workspaceId ?? undefined;
}

/**
 * For WORKER: returns their workspaceId or throws if missing.
 * For SUPER_ADMIN: returns query workspaceId or undefined (global).
 */
export function requireWorkspaceForWorker(user: SessionUser): string | undefined {
  if (user.role === "WORKER") {
    if (!user.workspaceId) {
      const err = new Error("WORKER must have workspaceId");
      (err as any).code = "FORBIDDEN";
      throw err;
    }
    return user.workspaceId;
  }
  return undefined;
}
