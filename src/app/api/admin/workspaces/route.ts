import { NextResponse } from "next/server";
import { requireAuth, assertSuperAdmin } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { assertSameOriginForMutation } from "@/lib/security";
import { createSubscriptionFromPlan } from "@/services/subscriptions";

export async function GET() {
  try {
    const user = await requireAuth();
    assertSuperAdmin(user);
    const list = await prisma.workspace.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        subscriptions: {
          orderBy: [{ startsAt: "desc" }, { createdAt: "desc" }],
          take: 1,
          select: {
            id: true,
            status: true,
            startsAt: true,
            expiresAt: true,
            graceUntil: true,
            planCode: true,
            planTitle: true,
          },
        },
        _count: {
          select: { users: true, sourceConnections: true },
        },
      },
    });
    return NextResponse.json(
      list.map((w) => ({
        id: w.id,
        title: w.title,
        slug: w.slug,
        isActive: w.isActive,
        createdAt: w.createdAt,
        usersCount: w._count.users,
        sourceConnectionsCount: w._count.sourceConnections,
        currentSubscription: w.subscriptions[0] ?? null,
      }))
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
    const title = body.title ?? "Workspace";
    const slug = (body.slug ?? title.toLowerCase().replace(/\s+/g, "-")).slice(0, 64);
    if (!slug) return NextResponse.json({ error: "slug required" }, { status: 400 });
    const result = await prisma.$transaction(async (tx) => {
      const workspace = await tx.workspace.create({
        data: { title, slug, isActive: true },
      });

      const plan =
        (await tx.plan.findUnique({
          where: { code: "starter-30" },
          select: { id: true, code: true, title: true, priceAmount: true, priceCurrency: true, durationDays: true, isActive: true },
        })) ||
        (await tx.plan.findFirst({
          where: { isActive: true },
          orderBy: { createdAt: "asc" },
          select: { id: true, code: true, title: true, priceAmount: true, priceCurrency: true, durationDays: true, isActive: true },
        }));

      if (plan && plan.isActive) {
        await createSubscriptionFromPlan(
          {
            workspaceId: workspace.id,
            planId: plan.id,
            planCode: plan.code,
            planTitle: plan.title,
            priceAmount: plan.priceAmount,
            priceCurrency: plan.priceCurrency,
            durationDays: plan.durationDays,
            startsAt: new Date(),
            status: "ACTIVE",
          },
          tx,
        );
      }

      return workspace;
    });

    return NextResponse.json(result);
  } catch (e: any) {
    if (e?.code === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (e?.code === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    if (e?.code === "P2002") return NextResponse.json({ error: "Workspace with this slug already exists" }, { status: 400 });
    throw e;
  }
}
