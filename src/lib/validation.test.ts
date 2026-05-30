import test from "node:test";
import assert from "node:assert/strict";
import {
  accountCreateSchema,
  sourceConnectionCreateSchema,
  sourceConnectionUpdateSchema,
} from "@/lib/validation";

test("accountCreateSchema rejects max < min", () => {
  const parsed = accountCreateSchema.safeParse({
    title: "A",
    accessToken: "x".repeat(60),
    telegramUsername: "@valid_name",
    minAmountFilter: 200,
    maxAmountFilter: 100,
  });
  assert.equal(parsed.success, false);
});

test("sourceConnectionCreateSchema validates required fields", () => {
  const parsed = sourceConnectionCreateSchema.safeParse({
    title: "Main connection",
    accessToken: "x".repeat(64),
    syncMode: "FAST",
  });
  assert.equal(parsed.success, true);
});

test("sourceConnectionUpdateSchema requires at least one field", () => {
  const empty = sourceConnectionUpdateSchema.safeParse({});
  assert.equal(empty.success, false);

  const withField = sourceConnectionUpdateSchema.safeParse({ isActive: true });
  assert.equal(withField.success, true);
});

test("sourceConnection schemas reject max take amount lower than min", () => {
  const createParsed = sourceConnectionCreateSchema.safeParse({
    title: "Main connection",
    accessToken: "x".repeat(64),
    minTakeAmountRub: 500,
    maxTakeAmountRub: 100,
  });
  assert.equal(createParsed.success, false);

  const updateParsed = sourceConnectionUpdateSchema.safeParse({
    minTakeAmountRub: 500,
    maxTakeAmountRub: 100,
  });
  assert.equal(updateParsed.success, false);
});
