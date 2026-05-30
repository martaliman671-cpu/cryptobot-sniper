import { requireAuth } from "@/lib/rbac";
import { subscribe } from "@/lib/realtime";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await requireAuth().catch(() => null);
  if (!user) {
    return new Response("Unauthorized", { status: 401 });
  }
  let workspaceId: string | undefined;
  const ownerUserId = user.role === "WORKER" ? user.id : undefined;
  if (user.role !== "SUPER_ADMIN") {
    if (!user.workspaceId) return new Response("Forbidden", { status: 403 });
    workspaceId = user.workspaceId;
  } else {
    const { searchParams } = new URL(req.url);
    workspaceId = searchParams.get("workspaceId") ?? undefined;
    if (!workspaceId) return new Response("workspaceId required", { status: 400 });
  }

  let unsub: (() => void) | null = null;
  let keepAlive: ReturnType<typeof setInterval> | null = null;
  const stream = new ReadableStream({
    start(controller) {
      const encoder = new TextEncoder();
      const send = (data: object) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
      };
      send({ type: "connected", workspaceId });
      unsub = subscribe(workspaceId, async (payload) => {
        if (!ownerUserId) {
          send(payload);
          return;
        }

        const sourceConnectionId = payload.sourceConnectionId ?? null;
        if (sourceConnectionId) {
          const connection = await prisma.sourceConnection.findUnique({
            where: { id: sourceConnectionId },
            select: { ownerUserId: true },
          });
          if (connection?.ownerUserId !== ownerUserId) {
            return;
          }
          send(payload);
          return;
        }

        if (!payload.caughtOrderId) {
          return;
        }

        const order = await prisma.caughtOrder.findUnique({
          where: { id: payload.caughtOrderId },
          select: {
            sourceConnection: {
              select: { ownerUserId: true },
            },
          },
        });
        if (order?.sourceConnection?.ownerUserId !== ownerUserId) {
          return;
        }
        send(payload);
      });
      keepAlive = setInterval(() => send({ type: "ping", at: new Date().toISOString() }), 25000);
    },
    cancel() {
      if (typeof unsub === "function") unsub();
      if (keepAlive) clearInterval(keepAlive);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store, no-cache",
      Connection: "keep-alive",
    },
  });
}
