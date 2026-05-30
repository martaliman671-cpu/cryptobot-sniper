export const DEFAULT_MAX_ACTIVE_CONNECTIONS_PER_WORKSPACE = 50;

// Ingestion / polling
export const DEFAULT_INGESTION_TICK_MS = 100;
export const DEFAULT_SOURCE_SYNC_TIMEOUT_MS = 5000;
export const DEFAULT_MAX_PARALLEL_SOURCE_SYNCS = 8;

// Rate limiting (per SourceConnection)
// ориентир: не более ~500 запросов в минуту
export const DEFAULT_MAX_REQUESTS_PER_MINUTE_PER_CONNECTION = 500;

