import { NextResponse } from "next/server";
import { requireAuth, assertSuperAdmin } from "@/lib/rbac";
import * as subscriptionsService from "@/services/subscriptions";
import { assertSameOriginForMutation } from "@/lib/security";

const SUBSCRIPTION_STATUSES = new Set(["PENDING_PAYMENT", "ACTIVE", "EXPIRED", "CANCELED", "DISABLED"]);

export async function GET(req: Request) {
  try {
    const user = await requireAuth();
    assertSuperAdmin(user);
    const { searchParams } = new URL(req.url);
    const workspaceId = searchParams.get("workspaceId") ?? undefined;
    const statusRaw = searchParams.get("status");
    if (statusRaw && !SUBSCRIPTION_STATUSES.has(statusRaw)) {
      return NextResponse.json({ error: "Invalid status" }, { status: 400 });
    }
    const limit = Number(searchParams.get("limit") ?? 50);
    const offset = Number(searchParams.get("offset") ?? 0);
    const list = await subscriptionsService.listSubscriptions({
      workspaceId,
      status: statusRaw as any,
      limit,
      offset,
    });
    return NextResponse.json(
      list.map((item) => ({
        ...item,
        priceAmount: Number(item.priceAmount),
        plan: item.plan
          ? {
              ...item.plan,
              priceAmount: Number(item.plan.priceAmount),
            }
          : null,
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

    if (typeof body.workspaceId !== "string" || !body.workspaceId.trim()) {
      return NextResponse.json({ error: "workspaceId required" }, { status: 400 });
    }

    if (typeof body.planId !== "string" || !body.planId.trim()) {
      return NextResponse.json({ error: "planId required" }, { status: 400 });
    }

    const subscription = await subscriptionsService.grantWorkspaceSubscription({
      workspaceId: body.workspaceId.trim(),
      planId: body.planId.trim(),
      extendFromLatest: body.extendFromLatest !== false,
    });

    return NextResponse.json({
      ...subscription,
      priceAmount: Number(subscription.priceAmount),
    });
  } catch (e: any) {
    if (e?.code === "WORKSPACE_NOT_FOUND") return NextResponse.json({ error: "Workspace not found" }, { status: 404 });
    if (e?.code === "PLAN_NOT_FOUND") return NextResponse.json({ error: "Plan not found or inactive" }, { status: 400 });
    if (e?.code === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (e?.code === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    throw e;
  }
}
