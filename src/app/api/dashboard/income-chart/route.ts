import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { getWorkspaceScope } from "@/lib/workspace";
import * as dashboardService from "@/services/dashboard";
import { getWorkerOwnedSourceConnectionOwnerId } from "@/lib/worker-visibility";

export async function GET(req: Request) {
  try {
    const user = await requireAuth();
    const { searchParams } = new URL(req.url);
    const workspaceId = getWorkspaceScope(user, searchParams.get("workspaceId"));
    const ownerUserId = getWorkerOwnedSourceConnectionOwnerId(user);
    if (user.role === "WORKER" && !workspaceId) {
      return NextResponse.json({ error: "workspaceId required for worker" }, { status: 400 });
    }
    const days = Math.min(90, Math.max(7, parseInt(searchParams.get("days") || "14", 10) || 14));
    const data = await dashboardService.getIncomeChart(days, workspaceId, ownerUserId);
    return NextResponse.json(data);
  } catch (e: any) {
    if (e?.code === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (e?.code === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    throw e;
  }
}
