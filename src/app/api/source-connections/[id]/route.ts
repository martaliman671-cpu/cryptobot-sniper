import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import * as sourceConnections from "@/services/source-connections";
import { sourceConnectionUpdateSchema } from "@/lib/validation";
import { assertSameOriginForMutation } from "@/lib/security";
import { resolveSourceConnectionScope } from "@/lib/source-connection-scope";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAuth();
    const scope = resolveSourceConnectionScope(user, req);
    if (scope instanceof NextResponse) return scope;

    const { id } = await params;
    const conn = await sourceConnections.getSourceConnection(scope, id);
    if (!conn) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json(conn);
  } catch (e: any) {
    if (e?.code === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (e?.code === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    throw e;
  }
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOriginForMutation(req);
    const user = await requireAuth();
    const scope = resolveSourceConnectionScope(user, req);
    if (scope instanceof NextResponse) return scope;

    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const parsed = sourceConnectionUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid payload" },
        { status: 400 },
      );
    }

    const conn = await sourceConnections.updateSourceConnection(scope, id, {
      title: parsed.data.title,
      accessToken: parsed.data.accessToken,
      runtimeMode: parsed.data.runtimeMode,
      apiBaseUrl: parsed.data.apiBaseUrl || null,
      browserDebugUrl: parsed.data.browserDebugUrl || null,
      captureNodeId: parsed.data.captureNodeId || null,
      confirmMethodId: parsed.data.confirmMethodId || null,
      requestTimeoutMs: parsed.data.requestTimeoutMs,
      minTakeAmountRub: parsed.data.minTakeAmountRub,
      maxTakeAmountRub: parsed.data.maxTakeAmountRub,
      syncMode: parsed.data.syncMode,
      isActive: parsed.data.isActive,
    });
    if (!conn) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json(conn);
  } catch (e: any) {
    if (e?.code === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (e?.code === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    throw e;
  }
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOriginForMutation(req);
    const user = await requireAuth();
    const scope = resolveSourceConnectionScope(user, req);
    if (scope instanceof NextResponse) return scope;

    const { id } = await params;
    const ok = await sourceConnections.deleteSourceConnection(scope, id);
    if (!ok) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (e: any) {
    if (e?.code === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (e?.code === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    throw e;
  }
}
