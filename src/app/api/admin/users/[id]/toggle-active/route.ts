import { NextResponse } from "next/server";
import { requireAuth, assertSuperAdmin } from "@/lib/rbac";
import { assertSameOriginForMutation } from "@/lib/security";
import { prisma } from "@/lib/db";
import { setUserPanelAccess } from "@/services/user-access";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOriginForMutation(req);
    const user = await requireAuth();
    assertSuperAdmin(user);
    const { id } = await params;
    const body = await req.json().catch(() => ({}));

    if (typeof body.isActive !== "boolean") {
      return NextResponse.json({ error: "isActive boolean required" }, { status: 400 });
    }

    const result = await prisma.$transaction((tx) =>
      setUserPanelAccess(
        id,
        body.isActive,
        {
          issuedByUserId: user.id,
          deliveryChannel: "MANUAL",
          payload: {
            issuedFor: "SUPER_ADMIN_PANEL",
            changedBy: "USER_TOGGLE_ACTIVE",
          },
        },
        tx,
      ),
    );

    const updated = "accessGrant" in result
      ? {
          ...result.user,
          accessGranted: true,
          accessReason: "OK",
        }
      : {
          ...result.user,
          accessGranted: false,
          revokedAccessGrantCount: result.revokedAccessGrantCount,
        };

    return NextResponse.json(updated);
  } catch (e: any) {
    if (e?.code === "SUBSCRIPTION_REQUIRED") {
      return NextResponse.json(
        {
          error: getSubscriptionErrorMessage(e?.details?.reason),
          reason: e?.details?.reason ?? null,
        },
        { status: 409 },
      );
    }
    if (e?.code === "USER_ACCESS_NOT_SUPPORTED") {
      return NextResponse.json({ error: "This user access cannot be managed here" }, { status: 400 });
    }
    if (e?.code === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (e?.code === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    if (e?.code === "P2025") return NextResponse.json({ error: "User not found" }, { status: 404 });
    throw e;
  }
}

function getSubscriptionErrorMessage(reason?: string) {
  if (reason === "NO_SUBSCRIPTION") return "Сначала выдайте подписку для этого воркспейса";
  if (reason === "SUBSCRIPTION_EXPIRED") return "Подписка воркспейса истекла. Сначала продлите ее";
  if (reason === "SUBSCRIPTION_INACTIVE") return "Подписка воркспейса сейчас не активна";
  if (reason === "SUBSCRIPTION_NOT_STARTED") return "Подписка воркспейса еще не началась";
  if (reason === "WORKSPACE_DISABLED") return "Воркспейс выключен";
  return "Нельзя включить доступ пользователя, пока у воркспейса нет активной подписки";
}
