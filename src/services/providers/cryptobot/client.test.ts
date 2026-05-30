import test from "node:test";
import assert from "node:assert/strict";
import { shouldUseLiveBrowserTransport } from "@/services/providers/cryptobot/client";

test("shouldUseLiveBrowserTransport requires live runtime and source connection id", () => {
  assert.equal(
    shouldUseLiveBrowserTransport({
      accessToken: "token",
      runtimeMode: "LIVE_BROWSER_TOKEN",
      sourceConnectionId: "source-1",
    }),
    true,
  );

  assert.equal(
    shouldUseLiveBrowserTransport({
      accessToken: "token",
      runtimeMode: "LIVE_BROWSER_TOKEN",
      sourceConnectionId: "   ",
    }),
    false,
  );

  assert.equal(
    shouldUseLiveBrowserTransport({
      accessToken: "token",
      runtimeMode: "MOCK",
      sourceConnectionId: "source-1",
    }),
    false,
  );
});
