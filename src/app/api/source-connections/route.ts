import { NextResponse } from "next/server";
import { requireAuth, assertTenantMember, assertWorkspaceAccess } from "@/lib/rbac";
import * as sourceConnections from "@/services/source-connections";
import { sourceConnectionCreateSchema } from "@/lib/validation";
import { assertSameOriginForMutation } from "@/lib/security";
import { resolveSourceConnectionScope } from "@/lib/source-connection-scope";

export async function GET(req: Request) {
  try {
    const user = await requireAuth();
    const scope = resolveSourceConnectionScope(user, req);
    if (scope instanceof NextResponse) return scope;

    const list = await sourceConnections.listSourceConnections(scope);
    return NextResponse.json(list);
  } catch (e: any) {
    if (e?.code === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (e?.code === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    throw e;
  }
}

export async function POST(req: Request) {
  try {
    assertSameOriginForMutation(req);
    const user = await requireAuth();
    const body = await req.json().catch(() => ({}));
    const parsed = sourceConnectionCreateSchema.safeParse({
      ...body,
      title: body?.title ?? "Connection",
    });
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid payload" },
        { status: 400 },
      );
    }

    const payload = parsed.data;
    let workspaceId: string | undefined;
    if (user.role === "SUPER_ADMIN") {
      workspaceId = payload.workspaceId;
      if (workspaceId) {
        assertWorkspaceAccess(user, workspaceId);
      }
    } else {
      assertTenantMember(user);
      workspaceId = user.workspaceId ?? undefined;
    }
    if (!workspaceId) {
      return NextResponse.json({ error: "workspaceId required" }, { status: 400 });
    }

    const conn = await sourceConnections.createSourceConnection({
      workspaceId,
      ownerUserId: user.role === "SUPER_ADMIN" ? null : user.id,
      title: payload.title,
      accessToken: payload.accessToken,
      type: "CRYPTOBOT_TOKEN",
      tokenSource: "APP_CR_BOT_BROWSER",
      runtimeMode: payload.runtimeMode,
      apiBaseUrl: payload.apiBaseUrl || null,
      browserDebugUrl: payload.browserDebugUrl || null,
      captureNodeId: payload.captureNodeId || null,
      confirmMethodId: payload.confirmMethodId || null,
      requestTimeoutMs: payload.requestTimeoutMs,
      minTakeAmountRub: payload.minTakeAmountRub,
      maxTakeAmountRub: payload.maxTakeAmountRub,
      syncMode: payload.syncMode,
    });
    return NextResponse.json(conn);
  } catch (e: any) {
    if (e?.code === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (e?.code === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    if (e?.code === "TOO_MANY_ACTIVE_CONNECTIONS") {
      return NextResponse.json({ error: "Too many active connections for this workspace" }, { status: 400 });
    }
    throw e;
  }
}
