import { NextResponse } from "next/server";
import { requireAuth, assertSuperAdmin } from "@/lib/rbac";
import { syncAllSourcesTick } from "@/services/cryptobot-ingestion";
import { assertSameOriginForMutation } from "@/lib/security";

export async function POST(req: Request) {
  try {
    assertSameOriginForMutation(req);
    const user = await requireAuth();
    assertSuperAdmin(user);
  } catch {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    await syncAllSourcesTick();
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Ingestion failed" }, { status: 500 });
  }
}
