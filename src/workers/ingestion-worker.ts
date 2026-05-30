/**
 * Standalone ingestion worker: быстрый polling CryptoBot через SourceConnection.
 * Запуск: npm run worker (нужны DATABASE_URL, TOKEN_ENCRYPTION_KEY, prisma generate).
 *
 * В проде имеет смысл вынести в отдельный процесс/контейнер и добавить Redis/очереди.
 */

import { syncAllSourcesTick, INGESTION_TICK_MS } from "@/services/cryptobot-ingestion";
import { waitForIngestionWake } from "@/services/ingestion-signals";

async function loop() {
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const startedAt = new Date();
    try {
      await syncAllSourcesTick();
    } catch (err) {
      console.error(startedAt.toISOString(), "syncAllSourcesTick error", err);
    }
    const elapsedMs = Date.now() - startedAt.getTime();
    const wake = await waitForIngestionWake(Math.max(0, INGESTION_TICK_MS - elapsedMs));
    if (wake.kind === "signal") {
      console.log(`[ingestion-worker] wake=signal reason=${wake.reason ?? "unknown"}`);
    }
  }
}

void loop();
