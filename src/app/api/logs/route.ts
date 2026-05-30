import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { getWorkspaceScope } from "@/lib/workspace";
import * as logsService from "@/services/logs";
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
    const sourceConnectionId =
      searchParams.get("sourceConnectionId") ||
      searchParams.get("accountId") ||
      undefined;
    const resultParam = searchParams.get("result");
    if (resultParam && resultParam !== "SUCCESS" && resultParam !== "ERROR") {
      return NextResponse.json({ error: "Invalid result filter" }, { status: 400 });
    }
    const from = searchParams.get("from") || undefined;
    const to = searchParams.get("to") || undefined;
    if (from && Number.isNaN(Date.parse(from))) {
      return NextResponse.json({ error: "Invalid from date" }, { status: 400 });
    }
    if (to && Number.isNaN(Date.parse(to))) {
      return NextResponse.json({ error: "Invalid to date" }, { status: 400 });
    }

    const filters = {
      workspaceId: workspaceId ?? undefined,
      ownerUserId,
      sourceConnectionId,
      from,
      to,
      result: (resultParam as "SUCCESS" | "ERROR" | null) || undefined,
      errorCode: searchParams.get("errorCode") || undefined,
      limit: Math.min(100, parseInt(searchParams.get("limit") || "50", 10) || 50),
      offset: parseInt(searchParams.get("offset") || "0", 10) || 0,
    };
    const result = await logsService.getLogs(filters);
    return NextResponse.json(result);
  } catch (e: any) {
    if (e?.code === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (e?.code === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    throw e;
  }
}
