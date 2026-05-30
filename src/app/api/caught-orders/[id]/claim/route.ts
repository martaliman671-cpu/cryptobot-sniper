import { NextResponse } from "next/server";
import { requireAuth, assertTenantMember } from "@/lib/rbac";
import * as ordersService from "@/services/orders";
import { assertSameOriginForMutation } from "@/lib/security";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    assertSameOriginForMutation(req);
    const user = await requireAuth();
    assertTenantMember(user);
    const { id } = await params;
    const order = await ordersService.claimOrder(id, user);
    return NextResponse.json({ ...order, amount: Number(order.amount) });
  } catch (e: any) {
    if (e?.code === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (e?.code === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    if (e?.code === "INVALID_STATUS_TRANSITION") {
      return NextResponse.json({ error: "Invalid status transition" }, { status: 409 });
    }
    if (e?.code === "NOT_FOUND") {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    throw e;
  }
}
