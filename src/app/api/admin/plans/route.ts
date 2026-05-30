import { NextResponse } from "next/server";
import { requireAuth, assertSuperAdmin } from "@/lib/rbac";
import { assertSameOriginForMutation } from "@/lib/security";
import * as plansService from "@/services/plans";

export async function GET(req: Request) {
  try {
    const user = await requireAuth();
    assertSuperAdmin(user);
    const { searchParams } = new URL(req.url);
    const includeInactive = searchParams.get("includeInactive") === "true";
    const plans = await plansService.listPlans(includeInactive);
    return NextResponse.json(
      plans.map((plan) => ({
        ...plan,
        priceAmount: Number(plan.priceAmount),
      })),
    );
  } catch (e: any) {
    if (e?.code === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (e?.code === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    throw e;
  }
}

export async function POST(req: Request) {
  try {
    assertSameOriginForMutation(req);
    const user = await requireAuth();
    assertSuperAdmin(user);
    const body = await req.json().catch(() => ({}));
    if (!body.code || !body.title) {
      return NextResponse.json({ error: "code and title required" }, { status: 400 });
    }
    if (typeof body.durationDays !== "number" || body.durationDays <= 0) {
      return NextResponse.json({ error: "durationDays must be > 0" }, { status: 400 });
    }
    if (body.priceAmount == null || Number.isNaN(Number(body.priceAmount))) {
      return NextResponse.json({ error: "priceAmount is invalid" }, { status: 400 });
    }

    const plan = await plansService.createPlan({
      code: String(body.code),
      title: String(body.title),
      priceAmount: body.priceAmount,
      priceCurrency: String(body.priceCurrency ?? "RUB"),
      durationDays: body.durationDays,
      description: typeof body.description === "string" ? body.description : undefined,
      isActive: typeof body.isActive === "boolean" ? body.isActive : true,
    });
    return NextResponse.json({ ...plan, priceAmount: Number(plan.priceAmount) });
  } catch (e: any) {
    if (e?.code === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (e?.code === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    if (e?.code === "P2002") return NextResponse.json({ error: "Plan code already exists" }, { status: 400 });
    throw e;
  }
}
