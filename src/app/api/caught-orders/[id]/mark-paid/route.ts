import { NextResponse } from "next/server";
import { assertSameOriginForMutation } from "@/lib/security";
import { requireAuth } from "@/lib/rbac";
import { caughtOrderMarkSchema } from "@/lib/validation";
import { getCaughtOrderForUser } from "@/services/orders";
import { markCaughtOrderPaidAndConfirm } from "@/services/caught-order-payment";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    assertSameOriginForMutation(req);
    const user = await requireAuth();
    const { id } = await params;

    const body = await req.json().catch(() => ({}));
    const parsed = caughtOrderMarkSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid payload" },
        { status: 400 },
      );
    }

    const result = await markCaughtOrderPaidAndConfirm({
      orderId: id,
      user,
      comment: parsed.data.comment?.trim() || undefined,
    });

    const order = await getCaughtOrderForUser(id, user);

    return NextResponse.json({
      ok: true,
      localStatus: result.localStatus,
      remoteConfirmStatus: result.remoteConfirmStatus,
      remoteConfirmError: result.remoteConfirmError,
      remoteStatus: result.remoteStatus,
      order: order
        ? {
            ...order,
            amount: Number(order.amount),
            incomingOrder: order.incomingOrder
              ? {
                  ...order.incomingOrder,
                  fiatAmount: Number(order.incomingOrder.fiatAmount),
                }
              : null,
          }
        : null,
    });
  } catch (e: any) {
    if (e?.code === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (e?.code === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    if (e?.code === "NOT_FOUND") return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (e?.code === "INVALID_STATUS_TRANSITION") {
      return NextResponse.json({ error: "Invalid status transition" }, { status: 409 });
    }
    throw e;
  }
}
