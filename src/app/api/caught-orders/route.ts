import { NextResponse } from "next/server";
import type { CaughtOrderStatus } from "@prisma/client";
import { assertWorkspaceAccess, requireAuth } from "@/lib/rbac";
import { caughtOrderStatusSchema } from "@/lib/validation";
import * as ordersService from "@/services/orders";

export async function GET(req: Request) {
  try {
    const user = await requireAuth();
    const { searchParams } = new URL(req.url);
    const limitParam = Number(searchParams.get("limit") ?? 150);
    const limit = Number.isFinite(limitParam) ? Math.min(Math.max(Math.floor(limitParam), 1), 300) : 150;
    const statusParam = searchParams.get("status");
    const statuses = statusParam
      ? statusParam
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

    const parsedStatuses: CaughtOrderStatus[] = [];
    for (const status of statuses) {
      const parsed = caughtOrderStatusSchema.safeParse(status);
      if (!parsed.success) {
        return NextResponse.json({ error: `Invalid status: ${status}` }, { status: 400 });
      }
      parsedStatuses.push(parsed.data);
    }

    let workspaceId: string;
    if (user.role !== "SUPER_ADMIN") {
      if (!user.workspaceId) {
        return NextResponse.json({ error: "User has no workspace" }, { status: 403 });
      }
      workspaceId = user.workspaceId;
    } else {
      const requestedWorkspaceId = searchParams.get("workspaceId");
      if (!requestedWorkspaceId) {
        return NextResponse.json({ error: "workspaceId query required for admin" }, { status: 400 });
      }
      assertWorkspaceAccess(user, requestedWorkspaceId);
      workspaceId = requestedWorkspaceId;
    }

    const list = await ordersService.listCaughtOrders(
      workspaceId,
      parsedStatuses.length ? parsedStatuses : undefined,
      limit,
      user,
    );

    return NextResponse.json(
      list.map((order) => ({
        ...order,
        amount: Number(order.amount),
      })),
    );
  } catch (e: any) {
    if (e?.code === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (e?.code === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    throw e;
  }
}
