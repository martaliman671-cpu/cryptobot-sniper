import { NextResponse } from "next/server";
import { requireAuth, assertSuperAdmin } from "@/lib/rbac";
import { assertSameOriginForMutation } from "@/lib/security";
import { markPaymentPaidAndProvision } from "@/services/tenant-provisioning";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOriginForMutation(_req);
    const user = await requireAuth();
    assertSuperAdmin(user);
    const { id } = await params;
    const result = await markPaymentPaidAndProvision(id);
    return NextResponse.json(result);
  } catch (e: any) {
    if (e?.code === "PAYMENT_NOT_FOUND") return NextResponse.json({ error: "Payment not found" }, { status: 404 });
    if (e?.code === "WORKSPACE_NOT_FOUND") return NextResponse.json({ error: "Workspace not found" }, { status: 400 });
    if (e?.code === "PAYMENT_PLAN_REQUIRED") return NextResponse.json({ error: "Payment has no plan" }, { status: 400 });
    if (e?.code === "INVALID_PAYMENT_STATUS") return NextResponse.json({ error: "Payment is not pending" }, { status: 409 });
    if (e?.code === "INVALID_PAYMENT_PAYLOAD") return NextResponse.json({ error: "Invalid payment payload" }, { status: 400 });
    if (e?.code === "P2002") return NextResponse.json({ error: "User or workspace already exists" }, { status: 400 });
    if (e?.code === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (e?.code === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    throw e;
  }
}
