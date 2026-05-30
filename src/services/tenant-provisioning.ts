import { hash } from "bcryptjs";
import { prisma } from "@/lib/db";
import { generateTemporaryPassword } from "@/lib/passwords";
import { createAccessGrant } from "@/services/access-grants";
import { createSubscriptionFromPlan } from "@/services/subscriptions";
import { upsertTelegramAccount } from "@/services/telegram-accounts";
import type { AccessGrantDeliveryChannel, Prisma } from "@prisma/client";

export type ProvisioningPayload =
  | {
      mode: "NEW_SUBSCRIPTION";
      customerEmail: string;
      customerName: string;
      workspaceTitle: string;
      workspaceSlug?: string;
      telegramUserId?: string;
      telegramUsername?: string;
      telegramFirstName?: string;
      telegramLastName?: string;
      deliveryChannel?: AccessGrantDeliveryChannel;
      issuedByUserId?: string;
    }
  | {
      mode: "RENEWAL";
      workspaceId: string;
      deliveryChannel?: AccessGrantDeliveryChannel;
      issuedByUserId?: string;
    };

export interface ProvisioningResult {
  paymentId: string;
  mode: ProvisioningPayload["mode"];
  workspaceId: string;
  subscriptionId: string;
  userId?: string;
  email?: string;
  generatedPassword?: string;
  alreadyPaid?: boolean;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseProvisioningPayload(payload: unknown): ProvisioningPayload {
  if (!isObject(payload) || typeof payload.mode !== "string") {
    const err = new Error("INVALID_PAYMENT_PAYLOAD");
    (err as any).code = "INVALID_PAYMENT_PAYLOAD";
    throw err;
  }

  if (
    payload.mode === "NEW_SUBSCRIPTION" &&
    typeof payload.customerEmail === "string" &&
    typeof payload.customerName === "string" &&
    typeof payload.workspaceTitle === "string"
  ) {
    return {
      mode: "NEW_SUBSCRIPTION",
      customerEmail: payload.customerEmail.trim().toLowerCase(),
      customerName: payload.customerName.trim(),
      workspaceTitle: payload.workspaceTitle.trim(),
      ...(typeof payload.workspaceSlug === "string" ? { workspaceSlug: payload.workspaceSlug.trim() } : {}),
      ...(typeof payload.telegramUserId === "string" ? { telegramUserId: payload.telegramUserId } : {}),
      ...(typeof payload.telegramUsername === "string" ? { telegramUsername: payload.telegramUsername } : {}),
      ...(typeof payload.telegramFirstName === "string" ? { telegramFirstName: payload.telegramFirstName } : {}),
      ...(typeof payload.telegramLastName === "string" ? { telegramLastName: payload.telegramLastName } : {}),
      ...(payload.deliveryChannel === "TELEGRAM" || payload.deliveryChannel === "MANUAL"
        ? { deliveryChannel: payload.deliveryChannel }
        : {}),
      ...(typeof payload.issuedByUserId === "string" ? { issuedByUserId: payload.issuedByUserId } : {}),
    };
  }

  if (payload.mode === "RENEWAL" && typeof payload.workspaceId === "string") {
    return {
      mode: "RENEWAL",
      workspaceId: payload.workspaceId,
      ...(payload.deliveryChannel === "TELEGRAM" || payload.deliveryChannel === "MANUAL"
        ? { deliveryChannel: payload.deliveryChannel }
        : {}),
      ...(typeof payload.issuedByUserId === "string" ? { issuedByUserId: payload.issuedByUserId } : {}),
    };
  }

  const err = new Error("INVALID_PAYMENT_PAYLOAD");
  (err as any).code = "INVALID_PAYMENT_PAYLOAD";
  throw err;
}

function slugify(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

async function createUniqueWorkspaceSlug(
  tx: Prisma.TransactionClient,
  preferredSlug: string | undefined,
  fallbackTitle: string,
) {
  const base = slugify(preferredSlug || fallbackTitle) || "tenant";
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const candidate = attempt === 0 ? base : `${base}-${attempt + 1}`.slice(0, 64);
    const existing = await tx.workspace.findUnique({ where: { slug: candidate }, select: { id: true } });
    if (!existing) return candidate;
  }

  const err = new Error("WORKSPACE_SLUG_GENERATION_FAILED");
  (err as any).code = "WORKSPACE_SLUG_GENERATION_FAILED";
  throw err;
}

function resolveDeliveryChannel(
  paymentTelegramAccountId: string | null,
  payloadChannel?: AccessGrantDeliveryChannel,
): AccessGrantDeliveryChannel {
  if (payloadChannel) return payloadChannel;
  return paymentTelegramAccountId ? "TELEGRAM" : "MANUAL";
}

function resolvePanelUrl() {
  return process.env.PANEL_BASE_URL || process.env.NEXTAUTH_URL || "http://localhost:3000";
}

function getCoverageEndDate(latest: { expiresAt: Date; graceUntil: Date | null } | null, now: Date) {
  if (!latest) return now;
  const graceOrExpiry = latest.graceUntil && latest.graceUntil > latest.expiresAt ? latest.graceUntil : latest.expiresAt;
  return graceOrExpiry > now ? graceOrExpiry : now;
}

export async function markPaymentPaidAndProvision(paymentId: string): Promise<ProvisioningResult> {
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findUnique({
      where: { id: paymentId },
      include: {
        plan: true,
        telegramAccount: true,
        workspace: true,
        subscription: true,
      },
    });

    if (!payment) {
      const err = new Error("PAYMENT_NOT_FOUND");
      (err as any).code = "PAYMENT_NOT_FOUND";
      throw err;
    }

    if (payment.status === "PAID") {
      return {
        paymentId: payment.id,
        mode: payment.workspaceId ? "RENEWAL" : "NEW_SUBSCRIPTION",
        workspaceId: payment.workspaceId ?? payment.subscription?.workspaceId ?? "",
        subscriptionId: payment.subscriptionId ?? "",
        alreadyPaid: true,
      };
    }

    if (payment.status !== "PENDING") {
      const err = new Error("INVALID_PAYMENT_STATUS");
      (err as any).code = "INVALID_PAYMENT_STATUS";
      throw err;
    }

    if (!payment.plan) {
      const err = new Error("PAYMENT_PLAN_REQUIRED");
      (err as any).code = "PAYMENT_PLAN_REQUIRED";
      throw err;
    }

    const payload = parseProvisioningPayload(payment.payload);

    if (payload.mode === "RENEWAL") {
      const workspace = await tx.workspace.findUnique({
        where: { id: payload.workspaceId },
        select: { id: true, title: true, slug: true, isActive: true },
      });
      if (!workspace) {
        const err = new Error("WORKSPACE_NOT_FOUND");
        (err as any).code = "WORKSPACE_NOT_FOUND";
        throw err;
      }

      const latestSubscription = await tx.tenantSubscription.findFirst({
        where: { workspaceId: workspace.id },
        orderBy: [{ expiresAt: "desc" }, { createdAt: "desc" }],
        select: {
          id: true,
          expiresAt: true,
          graceUntil: true,
        },
      });

      const startsAt = getCoverageEndDate(latestSubscription, now);
      const subscription = await createSubscriptionFromPlan(
        {
          workspaceId: workspace.id,
          planId: payment.plan.id,
          planCode: payment.plan.code,
          planTitle: payment.plan.title,
          priceAmount: payment.amount,
          priceCurrency: payment.currency,
          durationDays: payment.plan.durationDays,
          startsAt,
          status: "ACTIVE",
        },
        tx,
      );

      if (payment.telegramAccountId) {
        await tx.telegramAccount.update({
          where: { id: payment.telegramAccountId },
          data: { workspaceId: workspace.id },
        });
      }

      await tx.payment.update({
        where: { id: payment.id },
        data: {
          status: "PAID",
          paidAt: now,
          workspaceId: workspace.id,
          subscriptionId: subscription.id,
        },
      });

      return {
        paymentId: payment.id,
        mode: "RENEWAL",
        workspaceId: workspace.id,
        subscriptionId: subscription.id,
      };
    }

    const password = generateTemporaryPassword();
    const passwordHash = await hash(password, 10);
    const slug = await createUniqueWorkspaceSlug(tx, payload.workspaceSlug, payload.workspaceTitle);
    const workspace = await tx.workspace.create({
      data: {
        title: payload.workspaceTitle,
        slug,
        isActive: true,
      },
    });

    const user = await tx.user.create({
      data: {
        email: payload.customerEmail,
        name: payload.customerName,
        password: passwordHash,
        role: "TENANT_ADMIN",
        workspaceId: workspace.id,
        isActive: true,
      },
    });

    const subscription = await createSubscriptionFromPlan(
      {
        workspaceId: workspace.id,
        planId: payment.plan.id,
        planCode: payment.plan.code,
        planTitle: payment.plan.title,
        priceAmount: payment.amount,
        priceCurrency: payment.currency,
        durationDays: payment.plan.durationDays,
        startsAt: now,
        status: "ACTIVE",
      },
      tx,
    );

    const telegramAccount = payload.telegramUserId
      ? await upsertTelegramAccount(
          {
            telegramUserId: payload.telegramUserId,
            username: payload.telegramUsername ?? payment.telegramAccount?.username ?? null,
            firstName: payload.telegramFirstName ?? payment.telegramAccount?.firstName ?? null,
            lastName: payload.telegramLastName ?? payment.telegramAccount?.lastName ?? null,
            workspaceId: workspace.id,
            userId: user.id,
          },
          tx,
        )
      : payment.telegramAccountId
        ? await tx.telegramAccount.update({
            where: { id: payment.telegramAccountId },
            data: { workspaceId: workspace.id, userId: user.id },
          })
        : null;

    await createAccessGrant(
      {
        workspaceId: workspace.id,
        userId: user.id,
        subscriptionId: subscription.id,
        issuedByUserId: payload.issuedByUserId ?? null,
        deliveryChannel: resolveDeliveryChannel(telegramAccount?.id ?? payment.telegramAccountId, payload.deliveryChannel),
        loginSent: false,
        passwordSent: false,
        payload: {
          login: user.email,
          panelUrl: resolvePanelUrl(),
          workspaceSlug: workspace.slug,
          planCode: subscription.planCode,
        },
      },
      tx,
    );

    await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: "PAID",
        paidAt: now,
        workspaceId: workspace.id,
        subscriptionId: subscription.id,
        telegramAccountId: telegramAccount?.id ?? payment.telegramAccountId ?? null,
      },
    });

    return {
      paymentId: payment.id,
      mode: "NEW_SUBSCRIPTION",
      workspaceId: workspace.id,
      subscriptionId: subscription.id,
      userId: user.id,
      email: user.email,
      generatedPassword: password,
    };
  });
}
