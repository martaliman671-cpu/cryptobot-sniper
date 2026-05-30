import { NextResponse } from "next/server";
import { requireAuth, assertSuperAdmin } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { assertSameOriginForMutation } from "@/lib/security";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAuth();
    assertSuperAdmin(user);
    const { id } = await params;
    const workspace = await prisma.workspace.findUnique({
      where: { id },
      include: {
        subscriptions: {
          orderBy: [{ startsAt: "desc" }, { createdAt: "desc" }],
          take: 5,
        },
        _count: { select: { users: true, sourceConnections: true } },
      },
    });
    if (!workspace) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json({
      ...workspace,
      usersCount: workspace._count.users,
      sourceConnectionsCount: workspace._count.sourceConnections,
    });
  } catch (e: any) {
    if (e?.code === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (e?.code === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    throw e;
  }
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOriginForMutation(req);
    const user = await requireAuth();
    assertSuperAdmin(user);
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const data: { title?: string; slug?: string; isActive?: boolean } = {};
    if (typeof body.title === "string") data.title = body.title;
    if (typeof body.slug === "string") data.slug = body.slug.slice(0, 64);
    if (typeof body.isActive === "boolean") data.isActive = body.isActive;
    const workspace = await prisma.workspace.update({
      where: { id },
      data,
    });
    return NextResponse.json(workspace);
  } catch (e: any) {
    if (e?.code === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (e?.code === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    if (e?.code === "P2025") return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (e?.code === "P2002") return NextResponse.json({ error: "Slug already exists" }, { status: 400 });
    throw e;
  }
}
