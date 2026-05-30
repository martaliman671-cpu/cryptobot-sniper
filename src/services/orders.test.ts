import test from "node:test";
import assert from "node:assert/strict";
import { validateCaughtOrderTransition } from "@/services/orders";

test("validateCaughtOrderTransition allows valid state changes", () => {
  assert.equal(validateCaughtOrderTransition("NEW", "CLAIMED"), true);
  assert.equal(validateCaughtOrderTransition("CLAIMED", "PAID"), true);
  assert.equal(validateCaughtOrderTransition("PAID", "SUCCESS"), true);
});

test("validateCaughtOrderTransition blocks invalid state changes", () => {
  assert.equal(validateCaughtOrderTransition("NEW", "SUCCESS"), false);
  assert.equal(validateCaughtOrderTransition("SUCCESS", "FAILED"), false);
  assert.equal(validateCaughtOrderTransition("CANCELED", "NEW"), false);
});
