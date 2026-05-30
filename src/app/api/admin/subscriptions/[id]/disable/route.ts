import { NextResponse } from "next/server";
import { requireAuth, assertSuperAdmin } from "@/lib/rbac";
import { assertSameOriginForMutation } from "@/lib/security";
import { disableSubscription } from "@/services/subscriptions";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOriginForMutation(req);
    const user = await requireAuth();
    assertSuperAdmin(user);
    const { id } = await params;
    const subscription = await disableSubscription(id);
    return NextResponse.json({
      ...subscription,
      priceAmount: Number(subscription.priceAmount),
    });
  } catch (e: any) {
    if (e?.code === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (e?.code === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    if (e?.code === "P2025") return NextResponse.json({ error: "Subscription not found" }, { status: 404 });
    throw e;
  }
}
