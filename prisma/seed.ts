import { PrismaClient, UserRole } from "@prisma/client";
import { hash } from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  await prisma.plan.upsert({
    where: { code: "starter-30" },
    update: {
      title: "Starter 30 days",
      priceAmount: "4900.00",
      priceCurrency: "RUB",
      durationDays: 30,
      isActive: true,
      description: "Базовый доступ к панели на 30 дней.",
    },
    create: {
      code: "starter-30",
      title: "Starter 30 days",
      priceAmount: "4900.00",
      priceCurrency: "RUB",
      durationDays: 30,
      isActive: true,
      description: "Базовый доступ к панели на 30 дней.",
    },
  });

  await prisma.plan.upsert({
    where: { code: "pro-30" },
    update: {
      title: "Pro 30 days",
      priceAmount: "8900.00",
      priceCurrency: "RUB",
      durationDays: 30,
      isActive: true,
      description: "Расширенный доступ к панели на 30 дней.",
    },
    create: {
      code: "pro-30",
      title: "Pro 30 days",
      priceAmount: "8900.00",
      priceCurrency: "RUB",
      durationDays: 30,
      isActive: true,
      description: "Расширенный доступ к панели на 30 дней.",
    },
  });

  await prisma.plan.upsert({
    where: { code: "pro-90" },
    update: {
      title: "Pro 90 days",
      priceAmount: "23900.00",
      priceCurrency: "RUB",
      durationDays: 90,
      isActive: true,
      description: "Расширенный доступ к панели на 90 дней.",
    },
    create: {
      code: "pro-90",
      title: "Pro 90 days",
      priceAmount: "23900.00",
      priceCurrency: "RUB",
      durationDays: 90,
      isActive: true,
      description: "Расширенный доступ к панели на 90 дней.",
    },
  });

  const workspace = await prisma.workspace.upsert({
    where: { slug: "default" },
    update: {},
    create: {
      title: "Default workspace",
      slug: "default",
      isActive: true,
    },
  });

  const starterPlan = await prisma.plan.findUnique({
    where: { code: "starter-30" },
    select: {
      id: true,
      code: true,
      title: true,
      priceAmount: true,
      priceCurrency: true,
      durationDays: true,
    },
  });

  if (starterPlan) {
    const existingActiveSubscription = await prisma.tenantSubscription.findFirst({
      where: {
        workspaceId: workspace.id,
        status: "ACTIVE",
        expiresAt: { gt: new Date() },
      },
      select: { id: true },
    });

    if (!existingActiveSubscription) {
      const startsAt = new Date();
      const expiresAt = new Date(startsAt);
      expiresAt.setDate(expiresAt.getDate() + starterPlan.durationDays);

      await prisma.tenantSubscription.create({
        data: {
          workspaceId: workspace.id,
          planId: starterPlan.id,
          planCode: starterPlan.code,
          planTitle: starterPlan.title,
          status: "ACTIVE",
          startsAt,
          expiresAt,
          graceUntil: null,
          priceAmount: starterPlan.priceAmount,
          priceCurrency: starterPlan.priceCurrency,
          durationDays: starterPlan.durationDays,
          autoRenew: false,
        },
      });
    }
  }

  const adminPassword = await hash("admin123", 10);
  const admin = await prisma.user.upsert({
    where: { email: "admin@example.com" },
    update: { password: adminPassword, name: "Super Admin", role: UserRole.SUPER_ADMIN, isActive: true },
    create: {
      email: "admin@example.com",
      name: "Super Admin",
      password: adminPassword,
      role: UserRole.SUPER_ADMIN,
      isActive: true,
    },
  });
  console.log("Super admin:", admin.email);

  const workerPassword = await hash("worker123", 10);
  const worker = await prisma.user.upsert({
    where: { email: "worker@example.com" },
    update: { password: workerPassword, name: "Demo Worker", role: UserRole.WORKER, workspaceId: workspace.id, isActive: true },
    create: {
      email: "worker@example.com",
      name: "Demo Worker",
      password: workerPassword,
      role: UserRole.WORKER,
      workspaceId: workspace.id,
      isActive: true,
    },
  });
  console.log("Worker:", worker.email, "workspace:", workspace.slug);
  console.log("Plans seeded: starter-30, pro-30, pro-90");
}

main()
  .then(() => prisma.$disconnect())
  .catch((e) => {
    console.error(e);
    prisma.$disconnect();
    process.exit(1);
  });
