import test from "node:test";
import assert from "node:assert/strict";
import {
  consumeImmediateRemoteConfirm,
  consumeImmediateSourceSync,
  requestImmediateRemoteConfirm,
  requestImmediateSourceSync,
} from "@/services/ingestion-nudges";

test("requestImmediateSourceSync is consumed once per source", () => {
  const sourceId = `source-${Date.now()}`;

  requestImmediateSourceSync(sourceId);

  assert.equal(consumeImmediateSourceSync(sourceId), true);
  assert.equal(consumeImmediateSourceSync(sourceId), false);
});

test("requestImmediateRemoteConfirm is consumed once per source", () => {
  const sourceId = `remote-confirm-${Date.now()}`;

  requestImmediateRemoteConfirm(sourceId);

  assert.equal(consumeImmediateRemoteConfirm(sourceId), true);
  assert.equal(consumeImmediateRemoteConfirm(sourceId), false);
});
