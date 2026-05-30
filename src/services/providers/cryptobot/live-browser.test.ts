import test from "node:test";
import assert from "node:assert/strict";
import {
  filterAndDedupePendingTakeCandidates,
  formatLiveCandidateLog,
  isClosedSessionLikeError,
  normalizeAccessTokenValue,
  resolveTakenExternalOrderId,
  shouldRetryLiveBrowserError,
  toPendingTakeCandidate,
} from "@/services/providers/cryptobot/live-browser";

test("normalizeAccessTokenValue preserves already encoded browser token", () => {
  const token = "abc%2Fdef%3Dghi";
  assert.equal(normalizeAccessTokenValue(token), token);
});

test("normalizeAccessTokenValue extracts token from cookie header", () => {
  const cookieHeader = "foo=1; access_token=plain/token=123; bar=2";
  assert.equal(normalizeAccessTokenValue(cookieHeader), "plain%2Ftoken%3D123");
});

test("toPendingTakeCandidate normalizes a remote queue item", () => {
  const queuedAt = 123456;
  const candidate = toPendingTakeCandidate(
    {
      id: "take-123",
      provider: "nspk",
      brand_name: "Merchant",
      amount_fiat: 199.99,
      payload: "payload-1",
      url: "https://app.send.tg/p2c/orders/1",
    },
    { queuedAt },
  );

  assert.deepEqual(candidate, {
    takeRequestId: "take-123",
    provider: "nspk",
    brandName: "Merchant",
    amountFiat: "199.99",
    payload: "payload-1",
    url: "https://app.send.tg/p2c/orders/1",
    queuedAt,
  });
});

test("filterAndDedupePendingTakeCandidates removes duplicates and respects amount range", () => {
  const candidates = filterAndDedupePendingTakeCandidates(
    [
      {
        takeRequestId: "take-low",
        amountFiat: "50",
        queuedAt: 1,
      },
      {
        takeRequestId: "take-ok",
        amountFiat: "150",
        queuedAt: 2,
      },
      {
        takeRequestId: "take-ok",
        amountFiat: "150",
        queuedAt: 3,
      },
      {
        takeRequestId: "take-high",
        amountFiat: "999",
        queuedAt: 4,
      },
      {
        takeRequestId: "take-nan",
        amountFiat: "not-a-number",
        queuedAt: 5,
      },
    ],
    {
      minTakeAmountRub: 100,
      maxTakeAmountRub: 500,
    },
  );

  assert.deepEqual(
    candidates.map((candidate) => candidate.takeRequestId),
    ["take-ok", "take-nan"],
  );
});

test("formatLiveCandidateLog renders the first candidate summary for logs", () => {
  const logLine = formatLiveCandidateLog({
    sourceConnectionId: "source-1",
    state: "SAFE_CANDIDATES",
    candidates: [
      {
        takeRequestId: "take-777",
        amountFiat: "240",
        queuedAt: 1,
      },
      {
        takeRequestId: "take-888",
        amountFiat: "360",
        queuedAt: 2,
      },
    ],
  });

  assert.equal(
    logLine,
    "[live-dom] source=source-1 state=SAFE_CANDIDATES count=2 firstTakeRequestId=take-777 firstAmount=240",
  );
});

test("formatLiveCandidateLog returns null for empty candidate list", () => {
  const logLine = formatLiveCandidateLog({
    sourceConnectionId: "source-1",
    state: "CANDIDATES",
    candidates: [],
  });

  assert.equal(logLine, null);
});

test("resolveTakenExternalOrderId falls back to candidate url when payload id is absent", () => {
  const externalOrderId = resolveTakenExternalOrderId(
    { ok: true },
    { url: "https://app.send.tg/p2c/orders/424242?back=orders" },
  );

  assert.equal(externalOrderId, "424242");
});

test("isClosedSessionLikeError detects closed page/browser failures", () => {
  assert.equal(
    isClosedSessionLikeError("locator.count: Target page, context or browser has been closed"),
    true,
  );
  assert.equal(
    isClosedSessionLikeError(new Error("page.evaluate: Execution context was destroyed")),
    true,
  );
  assert.equal(
    isClosedSessionLikeError(new Error("page.evaluate: ReferenceError: __name is not defined")),
    true,
  );
  assert.equal(
    isClosedSessionLikeError(new Error("execution context was invalidated")),
    true,
  );
  assert.equal(isClosedSessionLikeError("Request failed with status 401"), false);
});

test("shouldRetryLiveBrowserError retries only retryable closed-session network errors", () => {
  assert.equal(
    shouldRetryLiveBrowserError({
      kind: "NETWORK_ERROR",
      message: "page.evaluate: Target page, context or browser has been closed",
    }),
    true,
  );
  assert.equal(
    shouldRetryLiveBrowserError({
      kind: "CONTEXT_DESTROYED",
      message: "page.evaluate: ReferenceError: __name is not defined",
    }),
    true,
  );
  assert.equal(
    shouldRetryLiveBrowserError({
      kind: "NETWORK_ERROR",
      message: "Unexpected server response: 502",
    }),
    false,
  );
  assert.equal(
    shouldRetryLiveBrowserError({
      kind: "UNAUTHORIZED",
      message: "401",
    }),
    false,
  );
});
