import { NextResponse } from "next/server";
import { requireAuth, assertSuperAdmin } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { hash } from "bcryptjs";
import { assertSameOriginForMutation } from "@/lib/security";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOriginForMutation(req);
    const user = await requireAuth();
    assertSuperAdmin(user);
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const newPassword = body.newPassword ?? body.password;
    if (!newPassword || typeof newPassword !== "string" || newPassword.length < 6) {
      return NextResponse.json({ error: "newPassword required, min 6 characters" }, { status: 400 });
    }
    const hashed = await hash(newPassword, 10);
    await prisma.user.update({
      where: { id },
      data: { password: hashed },
    });
    return NextResponse.json({ ok: true });
  } catch (e: any) {
    if (e?.code === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (e?.code === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    if (e?.code === "P2025") return NextResponse.json({ error: "User not found" }, { status: 404 });
    throw e;
  }
}
