import { NextResponse } from "next/server";
import { requireAuth, assertSuperAdmin } from "@/lib/rbac";
import { assertSameOriginForMutation } from "@/lib/security";
import * as plansService from "@/services/plans";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOriginForMutation(req);
    const user = await requireAuth();
    assertSuperAdmin(user);
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const plan = await plansService.updatePlan(id, {
      ...(typeof body.title === "string" ? { title: body.title } : {}),
      ...(body.priceAmount != null ? { priceAmount: body.priceAmount } : {}),
      ...(typeof body.priceCurrency === "string" ? { priceCurrency: body.priceCurrency } : {}),
      ...(typeof body.durationDays === "number" ? { durationDays: body.durationDays } : {}),
      ...(body.description !== undefined ? { description: body.description } : {}),
      ...(typeof body.isActive === "boolean" ? { isActive: body.isActive } : {}),
    });
    return NextResponse.json({ ...plan, priceAmount: Number(plan.priceAmount) });
  } catch (e: any) {
    if (e?.code === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (e?.code === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    if (e?.code === "P2025") return NextResponse.json({ error: "Plan not found" }, { status: 404 });
    throw e;
  }
}
