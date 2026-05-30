import test from "node:test";
import assert from "node:assert/strict";
import {
  checkBrowserSession,
  isInvalidStatusErrorMessage,
  normalizeConfirmMethodId,
  shouldRetryRemoteConfirm,
} from "@/services/remote-confirm";

test("isInvalidStatusErrorMessage matches InvalidStatus regardless of whitespace/case", () => {
  assert.equal(isInvalidStatusErrorMessage("InvalidStatus"), true);
  assert.equal(isInvalidStatusErrorMessage(" invalid status "), true);
  assert.equal(isInvalidStatusErrorMessage("NotPaid"), false);
});

test("shouldRetryRemoteConfirm keeps retrying pending or retryable failures", () => {
  assert.equal(shouldRetryRemoteConfirm({ remoteConfirmStatus: "PENDING", remoteConfirmError: null }), true);
  assert.equal(shouldRetryRemoteConfirm({ remoteConfirmStatus: "ERROR", remoteConfirmError: "Timeout" }), true);
  assert.equal(shouldRetryRemoteConfirm({ remoteConfirmStatus: "FAILED", remoteConfirmError: "NotPaid" }), true);
  assert.equal(shouldRetryRemoteConfirm({ remoteConfirmStatus: "FAILED", remoteConfirmError: "InvalidMethod" }), false);
});

test("normalizeConfirmMethodId trims configured ids and drops empty values", () => {
  assert.equal(normalizeConfirmMethodId(" 69c239452dc1ebad6c0d4b31 "), "69c239452dc1ebad6c0d4b31");
  assert.equal(normalizeConfirmMethodId("   "), null);
  assert.equal(normalizeConfirmMethodId(null), null);
});

test("checkBrowserSession allows worker-managed live browser confirms without browserDebugUrl", () => {
  const sessionCheck = checkBrowserSession({
    runtimeMode: "LIVE_BROWSER_TOKEN",
    browserDebugUrl: null,
    captureNodeId: null,
    confirmMethodId: null,
  });

  assert.equal(sessionCheck.isLiveBrowserMode, true);
  assert.equal(sessionCheck.hasBrowserDebugUrl, false);
  assert.equal(sessionCheck.canProceed, true);
});
