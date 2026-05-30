import type { Session } from "next-auth";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-config";
import { prisma } from "@/lib/db";
import { getWorkspaceAccessState } from "@/services/subscriptions";
import type { UserRole } from "@prisma/client";

export type SessionUser = {
  id: string;
  email?: string | null;
  name?: string | null;
  role: UserRole;
  workspaceId?: string | null;
  isActive?: boolean | null;
  subscriptionId?: string | null;
  subscriptionStatus?: string | null;
  subscriptionExpiresAt?: Date | null;
  subscriptionGraceUntil?: Date | null;
};

function normalizeUser(session: Session | null): SessionUser | null {
  const u = session?.user as any;
  if (!u?.id || !u.role) return null;
  return {
    id: String(u.id),
    email: u.email ?? null,
    name: u.name ?? null,
    role: u.role as UserRole,
    workspaceId: (u.workspaceId as string | null) ?? null,
    isActive: typeof u.isActive === "boolean" ? u.isActive : true,
  };
}

export async function getCurrentSessionUser(): Promise<SessionUser | null> {
  const session = await getServerSession(authOptions());
  const user = normalizeUser(session);
  if (!user || user.isActive === false) return null;
  const freshUser = await prisma.user.findUnique({
    where: { id: user.id },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      workspaceId: true,
      isActive: true,
    },
  });
  if (!freshUser || freshUser.isActive === false) return null;

  const normalized: SessionUser = {
    id: freshUser.id,
    email: freshUser.email,
    name: freshUser.name,
    role: freshUser.role,
    workspaceId: freshUser.workspaceId ?? null,
    isActive: freshUser.isActive,
  };

  if (freshUser.role === "SUPER_ADMIN") {
    return normalized;
  }

  const accessState = await getWorkspaceAccessState(freshUser.workspaceId);
  if (!accessState.ok) return null;

  return {
    ...normalized,
    subscriptionId: accessState.subscription?.id ?? null,
    subscriptionStatus: accessState.subscription?.status ?? null,
    subscriptionExpiresAt: accessState.subscription?.expiresAt ?? null,
    subscriptionGraceUntil: accessState.subscription?.graceUntil ?? null,
  };
}

export async function requireAuth(): Promise<SessionUser> {
  const user = await getCurrentSessionUser();
  if (!user) {
    const err = new Error("UNAUTHORIZED");
    (err as any).code = "UNAUTHORIZED";
    throw err;
  }
  return user;
}

export function assertSuperAdmin(user: SessionUser) {
  if (user.role !== "SUPER_ADMIN") {
    const err = new Error("FORBIDDEN");
    (err as any).code = "FORBIDDEN";
    throw err;
  }
}

export function assertTenantMember(user: SessionUser) {
  if ((user.role !== "TENANT_ADMIN" && user.role !== "WORKER") || !user.workspaceId) {
    const err = new Error("FORBIDDEN");
    (err as any).code = "FORBIDDEN";
    throw err;
  }
}

export function assertWorker(user: SessionUser) {
  if (user.role !== "WORKER" || !user.workspaceId) {
    const err = new Error("FORBIDDEN");
    (err as any).code = "FORBIDDEN";
    throw err;
  }
}

export function assertTenantAdmin(user: SessionUser) {
  if (user.role !== "TENANT_ADMIN" || !user.workspaceId) {
    const err = new Error("FORBIDDEN");
    (err as any).code = "FORBIDDEN";
    throw err;
  }
}

export function assertWorkspaceAccess(user: SessionUser, workspaceId: string) {
  if (user.role === "SUPER_ADMIN") return;
  if ((user.role === "TENANT_ADMIN" || user.role === "WORKER") && user.workspaceId === workspaceId) return;

  const err = new Error("FORBIDDEN");
  (err as any).code = "FORBIDDEN";
  throw err;
}

