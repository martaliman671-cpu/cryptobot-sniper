import { NextResponse } from "next/server";
import { requireAuth, assertTenantMember } from "@/lib/rbac";
import * as ordersService from "@/services/orders";
import { caughtOrderMarkSchema } from "@/lib/validation";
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
    let body: { comment?: string } = {};
    try {
      if (req.headers.get("content-type")?.includes("application/json")) {
        body = await req.json();
      }
    } catch {
      /* no body */
    }
    const parsed = caughtOrderMarkSchema.safeParse(body);
    const comment = parsed.success ? parsed.data.comment : undefined;
    const order = await ordersService.markSuccess(id, user, comment);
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
