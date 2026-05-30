import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { getCaughtOrderForUser } from "@/services/orders";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await requireAuth();
  const { id } = await params;
  const order = await getCaughtOrderForUser(id, user);
  if (!order) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({
    ...order,
    amount: Number(order.amount),
    incomingOrder: order.incomingOrder
      ? {
          ...order.incomingOrder,
          fiatAmount: Number(order.incomingOrder.fiatAmount),
        }
      : null,
  });
}
