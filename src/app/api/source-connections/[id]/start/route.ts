import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import * as sourceConnections from "@/services/source-connections";
import { assertSameOriginForMutation } from "@/lib/security";
import { resolveSourceConnectionScope } from "@/lib/source-connection-scope";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOriginForMutation(req);
    const user = await requireAuth();
    const scope = resolveSourceConnectionScope(user, req);
    if (scope instanceof NextResponse) return scope;

    const { id } = await params;
    const conn = await sourceConnections.startSourceConnection(scope, id);
    if (!conn) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json(conn);
  } catch (e: any) {
    if (e?.code === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (e?.code === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    if (e?.code === "TOO_MANY_ACTIVE_CONNECTIONS") {
      return NextResponse.json({ error: "Too many active connections" }, { status: 400 });
    }
    throw e;
  }
}
