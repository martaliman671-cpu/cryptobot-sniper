import { prisma } from "../src/lib/db";
import { encryptToken, maskToken } from "../src/lib/crypto";

const workspaceSlug = process.env.LOCAL_LIVE_WORKSPACE_SLUG?.trim() || "default";
const title = process.env.LOCAL_LIVE_TITLE?.trim() || "Live CryptoBot";
const apiBaseUrl = process.env.LOCAL_LIVE_BASE_URL?.trim() || process.env.CRYPTOBOT_BASE_URL || "https://app.send.tg";
const browserDebugUrl = process.env.LOCAL_LIVE_BROWSER_DEBUG_URL?.trim() || process.env.LIVE_BROWSER_CDP_URL?.trim() || null;
const captureNodeId = process.env.LOCAL_LIVE_CAPTURE_NODE_ID?.trim() || process.env.CAPTURE_NODE_ID?.trim() || null;
const confirmMethodId = process.env.LOCAL_LIVE_CONFIRM_METHOD_ID?.trim() || "69c239452dc1ebad6c0d4b31";
const accessToken = process.env.LOCAL_LIVE_ACCESS_TOKEN?.trim();
const requestTimeoutMs = Number(process.env.LOCAL_LIVE_TIMEOUT_MS ?? "10000");

if (!accessToken) {
  throw new Error("LOCAL_LIVE_ACCESS_TOKEN is required");
}

const requiredAccessToken = accessToken;

const normalizedTimeoutMs = Number.isFinite(requestTimeoutMs) && requestTimeoutMs >= 2000
  ? Math.min(Math.floor(requestTimeoutMs), 30000)
  : 10000;

async function ensureActiveSubscription(workspaceId: string) {
  const now = new Date();
  const activeSubscription = await prisma.tenantSubscription.findFirst({
    where: {
      workspaceId,
      status: "ACTIVE",
      startsAt: { lte: now },
      OR: [
        { expiresAt: { gt: now } },
        { graceUntil: { gt: now } },
      ],
    },
    orderBy: [{ expiresAt: "desc" }, { createdAt: "desc" }],
  });

  if (activeSubscription) {
    return activeSubscription;
  }

  const plan = await prisma.plan.findFirst({
    where: { isActive: true },
    orderBy: [{ durationDays: "desc" }, { createdAt: "asc" }],
  });

  if (!plan) {
    throw new Error("No active plan found for local live setup");
  }

  const startsAt = now;
  const expiresAt = new Date(startsAt);
  expiresAt.setDate(expiresAt.getDate() + plan.durationDays);

  return prisma.tenantSubscription.create({
    data: {
      workspaceId,
      planId: plan.id,
      planCode: plan.code,
      planTitle: plan.title,
      status: "ACTIVE",
      startsAt,
      expiresAt,
      graceUntil: null,
      priceAmount: plan.priceAmount,
      priceCurrency: plan.priceCurrency,
      durationDays: plan.durationDays,
      autoRenew: false,
    },
  });
}

async function main() {
  const workspace = await prisma.workspace.findUnique({
    where: { slug: workspaceSlug },
    select: { id: true, slug: true, isActive: true },
  });

  if (!workspace) {
    throw new Error(`Workspace with slug "${workspaceSlug}" was not found`);
  }

  const encryptedToken = await encryptToken(requiredAccessToken);
  const previousConnections = await prisma.sourceConnection.findMany({
    where: { workspaceId: workspace.id },
    select: { id: true, title: true },
  });

  await prisma.$transaction(async (tx) => {
    await tx.workspace.update({
      where: { id: workspace.id },
      data: { isActive: true },
    });

    await tx.user.updateMany({
      where: { workspaceId: workspace.id },
      data: { isActive: true },
    });

    await tx.sourceConnection.deleteMany({
      where: { workspaceId: workspace.id },
    });

    await tx.sourceConnection.create({
      data: {
        workspaceId: workspace.id,
        title,
        type: "CRYPTOBOT_TOKEN",
        tokenSource: "APP_CR_BOT_BROWSER",
        runtimeMode: "LIVE_BROWSER_TOKEN",
        accessTokenEnc: encryptedToken,
        accessTokenHint: maskToken(requiredAccessToken),
        apiBaseUrl,
        browserDebugUrl,
        captureNodeId,
        confirmMethodId,
        requestTimeoutMs: normalizedTimeoutMs,
        isActive: true,
        status: "CONNECTED",
        syncMode: "FAST",
        requiresTokenRefresh: false,
        errorCount: 0,
        lastCursor: null,
        lastOrderExternalId: null,
        lastSyncedAt: null,
        lastSuccessAt: null,
        lastErrorAt: null,
        lastHttpStatus: null,
        lastErrorKind: null,
        lastErrorMessage: null,
        rateLimitedUntil: null,
        activeCooldownUntil: null,
      },
    });
  });

  const subscription = await ensureActiveSubscription(workspace.id);

  console.log(JSON.stringify({
    ok: true,
    workspaceSlug: workspace.slug,
    removedConnections: previousConnections.map((item) => item.title),
    createdConnection: {
      title,
      runtimeMode: "LIVE_BROWSER_TOKEN",
      apiBaseUrl,
      browserDebugUrl,
      captureNodeId,
      confirmMethodId,
      requestTimeoutMs: normalizedTimeoutMs,
      accessTokenHint: maskToken(requiredAccessToken),
    },
    subscription: {
      id: subscription.id,
      status: subscription.status,
      expiresAt: subscription.expiresAt.toISOString(),
    },
  }, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
