import { NextResponse } from "next/server";
import { requireAuth, assertSuperAdmin } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { hash } from "bcryptjs";
import { UserRole } from "@prisma/client";
import { assertSameOriginForMutation } from "@/lib/security";
import { getWorkspaceAccessState } from "@/services/subscriptions";
import { createAccessGrant } from "@/services/access-grants";

export async function POST(req: Request) {
  try {
    assertSameOriginForMutation(req);
    const user = await requireAuth();
    assertSuperAdmin(user);
    const body = await req.json().catch(() => ({}));
    const email = body.email?.trim()?.toLowerCase();
    const name = body.name?.trim() ?? "Worker";
    const password = body.password;
    const workspaceId = body.workspaceId;
    const requestedRole = typeof body.role === "string" ? body.role : "WORKER";
    if (!email) return NextResponse.json({ error: "email required" }, { status: 400 });
    if (!password || typeof password !== "string" || password.length < 6) {
      return NextResponse.json({ error: "password required, min 6 characters" }, { status: 400 });
    }
    if (!workspaceId) return NextResponse.json({ error: "workspaceId required" }, { status: 400 });
    if (requestedRole !== UserRole.WORKER && requestedRole !== UserRole.TENANT_ADMIN) {
      return NextResponse.json({ error: "role must be WORKER or TENANT_ADMIN" }, { status: 400 });
    }
    const hashed = await hash(password, 10);
    const result = await prisma.$transaction(async (tx) => {
      const workspace = await tx.workspace.findUnique({ where: { id: workspaceId } });
      if (!workspace) {
        return null;
      }

      const accessState = await getWorkspaceAccessState(workspaceId, new Date(), tx);
      const worker = await tx.user.create({
        data: {
          email,
          name,
          password: hashed,
          role: requestedRole,
          workspaceId,
          isActive: accessState.ok,
        },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          workspaceId: true,
          isActive: true,
          createdAt: true,
        },
      });

      if (accessState.ok && accessState.subscription) {
        await createAccessGrant(
          {
            workspaceId,
            userId: worker.id,
            subscriptionId: accessState.subscription.id,
            issuedByUserId: user.id,
            deliveryChannel: "MANUAL",
            loginSent: false,
            passwordSent: false,
            payload: {
              issuedFor: "SUPER_ADMIN_PANEL",
              createdBy: "WORKER_CREATE",
            },
          },
          tx,
        );
      }

      return {
        ...worker,
        accessGranted: accessState.ok,
        accessReason: accessState.reason,
      };
    });

    if (!result) return NextResponse.json({ error: "Workspace not found" }, { status: 400 });

    return NextResponse.json(result);
  } catch (e: any) {
    if (e?.code === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (e?.code === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    if (e?.code === "P2002") return NextResponse.json({ error: "User with this email already exists" }, { status: 400 });
    throw e;
  }
}
