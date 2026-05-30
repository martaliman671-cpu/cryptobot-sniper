import test from "node:test";
import assert from "node:assert/strict";
import { isSubscriptionActiveNow } from "@/services/subscriptions";

test("isSubscriptionActiveNow allows active subscription before expiresAt", () => {
  const now = new Date("2026-03-25T10:00:00.000Z");
  const state = isSubscriptionActiveNow(
    {
      status: "ACTIVE",
      startsAt: new Date("2026-03-20T10:00:00.000Z"),
      expiresAt: new Date("2026-03-30T10:00:00.000Z"),
      graceUntil: null,
    },
    now,
  );

  assert.equal(state.ok, true);
  assert.equal(state.reason, "OK");
});

test("isSubscriptionActiveNow respects future start date", () => {
  const now = new Date("2026-03-25T10:00:00.000Z");
  const state = isSubscriptionActiveNow(
    {
      status: "ACTIVE",
      startsAt: new Date("2026-03-26T10:00:00.000Z"),
      expiresAt: new Date("2026-04-26T10:00:00.000Z"),
      graceUntil: null,
    },
    now,
  );

  assert.equal(state.ok, false);
  assert.equal(state.reason, "SUBSCRIPTION_NOT_STARTED");
});

test("isSubscriptionActiveNow allows grace period after expiry", () => {
  const now = new Date("2026-03-25T10:00:00.000Z");
  const state = isSubscriptionActiveNow(
    {
      status: "ACTIVE",
      startsAt: new Date("2026-02-25T10:00:00.000Z"),
      expiresAt: new Date("2026-03-24T10:00:00.000Z"),
      graceUntil: new Date("2026-03-27T10:00:00.000Z"),
    },
    now,
  );

  assert.equal(state.ok, true);
  assert.equal(state.reason, "OK");
});
