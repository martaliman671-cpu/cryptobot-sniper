import { z } from "zod";

const accountBaseSchema = z.object({
  title: z.string().min(1).max(200),
  accessToken: z.string().min(50).max(2000),
  telegramUsername: z.string().max(100).regex(/^@?[a-zA-Z0-9_]*$/).optional().or(z.literal("")),
  minAmountFilter: z.number().min(0),
  maxAmountFilter: z.number().min(0),
});

export const accountCreateSchema = accountBaseSchema.refine((d) => d.maxAmountFilter >= d.minAmountFilter, {
  message: "Max amount must be >= min amount",
  path: ["maxAmountFilter"],
});

export const accountUpdateSchema = accountBaseSchema.partial().refine(
  (d) => d.minAmountFilter == null || d.maxAmountFilter == null || d.maxAmountFilter >= d.minAmountFilter,
  { message: "Max amount must be >= min amount", path: ["maxAmountFilter"] }
);

export const caughtOrderClaimSchema = z.object({});
export const caughtOrderMarkSchema = z.object({ comment: z.string().max(1000).optional() });

export const sourceConnectionCreateSchema = z.object({
  workspaceId: z.string().min(1).optional(),
  title: z.string().trim().min(1).max(200),
  accessToken: z.string().trim().min(20).max(4000),
  runtimeMode: z.enum(["MOCK", "LIVE_BROWSER_TOKEN"]).optional(),
  apiBaseUrl: z.string().trim().url().max(500).optional().or(z.literal("")),
  browserDebugUrl: z.string().trim().url().max(500).optional().or(z.literal("")),
  captureNodeId: z.string().trim().min(1).max(120).optional().or(z.literal("")),
  confirmMethodId: z.string().trim().min(1).max(200).optional().or(z.literal("")),
  requestTimeoutMs: z.number().int().min(1000).max(30000).optional(),
  minTakeAmountRub: z.number().int().min(0).max(1_000_000).optional(),
  maxTakeAmountRub: z.number().int().min(0).max(1_000_000).optional(),
  syncMode: z.enum(["FAST", "NORMAL"]).optional(),
}).refine(
  (data) =>
    data.minTakeAmountRub == null ||
    data.maxTakeAmountRub == null ||
    data.maxTakeAmountRub >= data.minTakeAmountRub,
  {
    message: "Максимальная сумма должна быть больше или равна минимальной",
    path: ["maxTakeAmountRub"],
  },
);

export const sourceConnectionUpdateSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    accessToken: z.string().trim().min(20).max(4000).optional(),
    runtimeMode: z.enum(["MOCK", "LIVE_BROWSER_TOKEN"]).optional(),
    apiBaseUrl: z.string().trim().url().max(500).optional().or(z.literal("")),
    browserDebugUrl: z.string().trim().url().max(500).optional().or(z.literal("")),
    captureNodeId: z.string().trim().min(1).max(120).optional().or(z.literal("")),
    confirmMethodId: z.string().trim().min(1).max(200).optional().or(z.literal("")),
    requestTimeoutMs: z.number().int().min(1000).max(30000).optional(),
    minTakeAmountRub: z.number().int().min(0).max(1_000_000).optional(),
    maxTakeAmountRub: z.number().int().min(0).max(1_000_000).optional(),
    syncMode: z.enum(["FAST", "NORMAL"]).optional(),
    isActive: z.boolean().optional(),
  })
  .refine(
    (data) =>
      data.minTakeAmountRub == null ||
      data.maxTakeAmountRub == null ||
      data.maxTakeAmountRub >= data.minTakeAmountRub,
    {
      message: "Максимальная сумма должна быть больше или равна минимальной",
      path: ["maxTakeAmountRub"],
    },
  )
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided",
  });

export const caughtOrderStatusSchema = z.enum([
  "NEW",
  "CLAIMED",
  "PAID",
  "SUCCESS",
  "FAILED",
  "CANCELED",
  "DISPUTED",
  "BANK_ERROR",
]);
