import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { decryptToken } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import { testConnection } from "@/services/providers/cryptobot/provider";
import { assertSameOriginForMutation } from "@/lib/security";
import { resolveSourceConnectionScope } from "@/lib/source-connection-scope";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOriginForMutation(req);
    const user = await requireAuth();
    const scope = resolveSourceConnectionScope(user, req);
    if (scope instanceof NextResponse) return scope;

    const { id } = await params;
    const conn = await prisma.sourceConnection.findFirst({
      where: {
        id,
        workspaceId: scope.workspaceId,
        ...(scope.ownerUserId ? { ownerUserId: scope.ownerUserId } : {}),
      },
    });
    if (!conn) return NextResponse.json({ error: "Not found" }, { status: 404 });

    let token: string;
    try {
      token = await decryptToken(conn.accessTokenEnc);
    } catch {
      await prisma.sourceConnection.update({
        where: { id: conn.id },
        data: {
          tokenLastValidatedAt: new Date(),
          lastErrorAt: new Date(),
          lastHttpStatus: null,
          lastErrorKind: "DECRYPT_ERROR",
          lastErrorMessage: "Token decrypt failed",
          requiresTokenRefresh: true,
        },
      });
      return NextResponse.json({ ok: false, error: "Token decrypt failed" }, { status: 200 });
    }

    const result = await testConnection({
      accessToken: token,
      sourceConnectionId: conn.id,
      runtimeMode: conn.runtimeMode,
      apiBaseUrl: conn.apiBaseUrl,
      browserDebugUrl: conn.browserDebugUrl,
      timeoutMs: conn.requestTimeoutMs,
      confirmMethodId: conn.confirmMethodId,
      minTakeAmountRub: conn.minTakeAmountRub,
      maxTakeAmountRub: conn.maxTakeAmountRub,
    });

    await prisma.sourceConnection.update({
      where: { id: conn.id },
      data: {
        tokenLastValidatedAt: new Date(),
        lastHttpStatus: result.ok ? 200 : (result.error.httpStatus ?? null),
        lastErrorKind: result.ok ? null : result.error.kind,
        lastErrorMessage: result.ok ? null : (result.error.message ?? "Connection failed"),
        requiresTokenRefresh: result.ok ? false : (result.error.requiresTokenRefresh ?? false),
      },
    });

    return NextResponse.json(
      result.ok
        ? {
            ok: true,
            error: null,
            runtimeMode: conn.runtimeMode,
            apiBaseUrl: conn.apiBaseUrl,
            message: conn.runtimeMode === "LIVE_BROWSER_TOKEN"
              ? "Live browser-context session is valid"
              : "Mock connection is ready",
          }
        : {
            ok: false,
            error: result.error?.message ?? "Connection failed",
            runtimeMode: conn.runtimeMode,
            apiBaseUrl: conn.apiBaseUrl,
          },
    );
  } catch (e: any) {
    if (e?.code === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (e?.code === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ ok: false, error: "Test failed" }, { status: 200 });
  }
}
