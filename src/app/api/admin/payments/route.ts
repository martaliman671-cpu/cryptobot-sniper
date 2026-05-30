import { NextResponse } from "next/server";
import { requireAuth, assertSuperAdmin } from "@/lib/rbac";
import { assertSameOriginForMutation } from "@/lib/security";
import * as paymentsService from "@/services/payments";

const PAYMENT_STATUSES = new Set(["PENDING", "PAID", "FAILED", "CANCELED"]);

function buildProvisioningPayload(body: Record<string, unknown>) {
  const mode = body.mode === "RENEWAL" ? "RENEWAL" : "NEW_SUBSCRIPTION";
  if (mode === "RENEWAL") {
    if (typeof body.workspaceId !== "string" || !body.workspaceId.trim()) {
      const err = new Error("workspaceId required for renewal");
      (err as any).code = "INVALID_PAYLOAD";
      throw err;
    }
    return {
      mode,
      workspaceId: body.workspaceId.trim(),
      ...(body.deliveryChannel === "TELEGRAM" || body.deliveryChannel === "MANUAL"
        ? { deliveryChannel: body.deliveryChannel }
        : {}),
    };
  }

  if (
    typeof body.customerEmail !== "string" ||
    typeof body.customerName !== "string" ||
    typeof body.workspaceTitle !== "string"
  ) {
    const err = new Error("customerEmail, customerName and workspaceTitle required");
    (err as any).code = "INVALID_PAYLOAD";
    throw err;
  }

  return {
    mode,
    customerEmail: body.customerEmail.trim().toLowerCase(),
    customerName: body.customerName.trim(),
    workspaceTitle: body.workspaceTitle.trim(),
    ...(typeof body.workspaceSlug === "string" ? { workspaceSlug: body.workspaceSlug.trim() } : {}),
    ...(typeof body.telegramUserId === "string" ? { telegramUserId: body.telegramUserId.trim() } : {}),
    ...(typeof body.telegramUsername === "string" ? { telegramUsername: body.telegramUsername.trim() } : {}),
    ...(typeof body.telegramFirstName === "string" ? { telegramFirstName: body.telegramFirstName.trim() } : {}),
    ...(typeof body.telegramLastName === "string" ? { telegramLastName: body.telegramLastName.trim() } : {}),
    ...(body.deliveryChannel === "TELEGRAM" || body.deliveryChannel === "MANUAL"
      ? { deliveryChannel: body.deliveryChannel }
      : {}),
  };
}

export async function GET(req: Request) {
  try {
    const user = await requireAuth();
    assertSuperAdmin(user);
    const { searchParams } = new URL(req.url);
    const workspaceId = searchParams.get("workspaceId") ?? undefined;
    const statusRaw = searchParams.get("status");
    if (statusRaw && !PAYMENT_STATUSES.has(statusRaw)) {
      return NextResponse.json({ error: "Invalid status" }, { status: 400 });
    }
    const limit = Number(searchParams.get("limit") ?? 50);
    const offset = Number(searchParams.get("offset") ?? 0);
    const payments = await paymentsService.listPayments({
      workspaceId,
      status: statusRaw as any,
      limit,
      offset,
    });
    return NextResponse.json(
      payments.map((payment) => ({
        ...payment,
        amount: Number(payment.amount),
        plan: payment.plan
          ? {
              ...payment.plan,
              priceAmount: Number(payment.plan.priceAmount),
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
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const provisioningPayload = buildProvisioningPayload(body);
    const payment = await paymentsService.createPendingPayment({
      provider: typeof body.provider === "string" ? body.provider : "manual",
      providerPaymentId: typeof body.providerPaymentId === "string" ? body.providerPaymentId : null,
      planId: typeof body.planId === "string" ? body.planId : undefined,
      planCode: typeof body.planCode === "string" ? body.planCode : undefined,
      workspaceId: typeof body.workspaceId === "string" ? body.workspaceId : undefined,
      telegramAccount:
        typeof body.telegramUserId === "string"
          ? {
              telegramUserId: body.telegramUserId.trim(),
              username: typeof body.telegramUsername === "string" ? body.telegramUsername.trim() : null,
              firstName: typeof body.telegramFirstName === "string" ? body.telegramFirstName.trim() : null,
              lastName: typeof body.telegramLastName === "string" ? body.telegramLastName.trim() : null,
            }
          : null,
      payload: provisioningPayload,
    });
    return NextResponse.json({
      ...payment,
      amount: Number(payment.amount),
      plan: payment.plan
        ? {
            ...payment.plan,
            priceAmount: Number(payment.plan.priceAmount),
          }
        : null,
    });
  } catch (e: any) {
    if (e?.code === "INVALID_PAYLOAD") return NextResponse.json({ error: e.message }, { status: 400 });
    if (e?.code === "PLAN_NOT_FOUND") return NextResponse.json({ error: "Plan not found or inactive" }, { status: 400 });
    if (e?.code === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (e?.code === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    if (e?.code === "P2002") return NextResponse.json({ error: "providerPaymentId must be unique" }, { status: 400 });
    throw e;
  }
}
