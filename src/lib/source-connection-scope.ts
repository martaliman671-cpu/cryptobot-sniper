import { NextResponse } from "next/server";
import {
  assertTenantMember,
  assertWorkspaceAccess,
  type SessionUser,
} from "@/lib/rbac";
import type { SourceConnectionScope } from "@/services/source-connections";

export function resolveSourceConnectionScope(
  user: SessionUser,
  req: Request,
): SourceConnectionScope | NextResponse {
  if (user.role === "SUPER_ADMIN") {
    const { searchParams } = new URL(req.url);
    const workspaceId = searchParams.get("workspaceId");
    if (!workspaceId) {
      return NextResponse.json({ error: "workspaceId query required for admin" }, { status: 400 });
    }
    assertWorkspaceAccess(user, workspaceId);
    return { workspaceId };
  }

  assertTenantMember(user);
  if (!user.workspaceId) {
    return NextResponse.json({ error: "Worker has no workspace" }, { status: 403 });
  }

  if (user.role === "WORKER") {
    return {
      workspaceId: user.workspaceId,
      ownerUserId: user.id,
    };
  }

  return { workspaceId: user.workspaceId };
}
