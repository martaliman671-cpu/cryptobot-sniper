import { prisma } from "@/lib/db";

export interface CreatePlanInput {
  code: string;
  title: string;
  priceAmount: number | string;
  priceCurrency: string;
  durationDays: number;
  description?: string;
  isActive?: boolean;
}

export interface UpdatePlanInput {
  title?: string;
  priceAmount?: number | string;
  priceCurrency?: string;
  durationDays?: number;
  description?: string | null;
  isActive?: boolean;
}

function normalizeCode(code: string): string {
  return code.trim().toLowerCase();
}

export async function listPlans(includeInactive = false) {
  return prisma.plan.findMany({
    where: includeInactive ? undefined : { isActive: true },
    orderBy: [{ isActive: "desc" }, { createdAt: "asc" }],
  });
}

export async function getPlanByCode(code: string) {
  return prisma.plan.findUnique({ where: { code: normalizeCode(code) } });
}

export async function getPlanById(id: string) {
  return prisma.plan.findUnique({ where: { id } });
}

export async function createPlan(input: CreatePlanInput) {
  return prisma.plan.create({
    data: {
      code: normalizeCode(input.code),
      title: input.title.trim(),
      priceAmount: String(input.priceAmount),
      priceCurrency: input.priceCurrency.trim().toUpperCase(),
      durationDays: input.durationDays,
      description: input.description?.trim() || null,
      isActive: input.isActive ?? true,
    },
  });
}

export async function updatePlan(id: string, input: UpdatePlanInput) {
  return prisma.plan.update({
    where: { id },
    data: {
      ...(typeof input.title === "string" ? { title: input.title.trim() } : {}),
      ...(input.priceAmount != null ? { priceAmount: String(input.priceAmount) } : {}),
      ...(typeof input.priceCurrency === "string"
        ? { priceCurrency: input.priceCurrency.trim().toUpperCase() }
        : {}),
      ...(typeof input.durationDays === "number" ? { durationDays: input.durationDays } : {}),
      ...(input.description !== undefined ? { description: input.description?.trim() || null } : {}),
      ...(typeof input.isActive === "boolean" ? { isActive: input.isActive } : {}),
    },
  });
}
