# Phase 1 Audit Report (2026-03-16)

## 1) Что изучено

- App Router структура: `src/app/(dashboard)`, `src/app/api/*`, `src/app/login`.
- Auth/RBAC: `src/lib/auth-config.ts`, `src/lib/rbac.ts`, `src/lib/auth.ts`.
- Prisma/доменные модели: `prisma/schema.prisma`.
- Ingestion/worker: `src/workers/ingestion-worker.ts`, `src/services/cryptobot-ingestion.ts`.
- Source connections/tokens: `src/services/source-connections.ts`, `src/lib/crypto.ts`.
- Orders/queue/statuses: `src/services/orders.ts`, `src/app/api/caught-orders/*`, `src/components/orders/*`.
- Dashboard/logs/analytics: `src/services/dashboard.ts`, `src/services/logs.ts`, `src/components/dashboard/*`, `src/components/analytics/*`, `src/components/logs/*`.

## 2) Карта потока данных

1. UI (`components/*`) делает `fetch` в `app/api/*`.
2. Route handlers проверяют сессию/роль через `requireAuth` + role checks (`assertSuperAdmin/assertWorker`).
3. Route handlers вызывают `services/*`.
4. Services работают с Prisma (`lib/db.ts`) и внешним провайдером (`services/providers/cryptobot/*`).
5. Worker (`npm run worker`) запускает polling цикл и пишет в `IncomingOrder/CaughtOrder/ProcessingAttempt`.
6. UI подписывается на SSE (`/api/orders/stream`) для realtime обновлений.

## 3) Найденные риски (до фиксов)

### Critical

1. `accessTokenEnc` возвращался в API ответа source-connections (утечка чувствительного поля).
2. Отсутствовала явная серверная защита mutation routes от cross-site origin (CSRF hardening gap).
3. В ingestion lock мог зависнуть после падения процесса (`isSyncRunning=true` навсегда).
4. Ingestion не ограничивал число ENRICH запросов в тик относительно целевого лимита `<=500 rpm`.

### High

5. Несколько mutation endpoints скрывали причины ошибок под общий `404`, что мешало корректной обработке и аудиту.
6. Рассинхрон статусов в UI (`OrderDetailPage`) и backend enum (`NEW/CLAIMED/...`) блокировал операторские действия.
7. UI/API рассинхрон по именам полей (`accountId/accountTitle` vs `sourceConnectionId/sourceConnectionTitle`) в logs/analytics.
8. `source-connections/[id]/test` мог возвращать внутренние текстовые ошибки.

### Medium

9. На source-connections create/update отсутствовала строгая body валидация.
10. Фильтры logs/caught-orders допускали невалидные query значения.
11. Не было минимального throttling для credentials login (brute force risk).

## 4) Что исправлено

1. Утечка токена:
   - `SafeSourceConnection` теперь исключает `accessTokenEnc` (`Omit<..., "accessTokenEnc">`).
   - Все API ответные DTO source-connections очищены.
2. CSRF/origin hardening:
   - Добавлен `assertSameOriginForMutation` (`src/lib/security.ts`).
   - Подключен к mutation endpoints source-connections, caught-orders, admin routes, ingestion trigger.
3. Валидация входа:
   - Добавлены Zod схемы для source-connections и caught-orders status.
   - Подключены в route handlers.
4. Ingestion stabilization:
   - Добавлен stale lock recovery (`SOURCE_LOCK_STALE_MS`) для `isSyncRunning`.
   - Добавлен bounded ENRICH budget per tick на базе `DEFAULT_MAX_REQUESTS_PER_MINUTE_PER_CONNECTION`.
5. Улучшена корректность API ошибок:
   - Для invalid transition возвращается `409` вместо смешанного `404`.
6. Починен UI/backend status sync:
   - `OrderDetailPage` переведен на реальные статусы/QR enum.
   - Dashboard карточки QR сверены с `READY`.
7. Совместимость logs/analytics:
   - Добавлены alias-поля `accountId/accountTitle` в сервисные ответы.
   - В logs API добавлен алиас query `accountId -> sourceConnectionId`.
8. Секьюрность ошибок test endpoint:
   - Внутренние ошибки больше не отдаются как сырой текст.
9. Auth hardening:
   - Добавлен in-memory login throttling в credentials authorize.
10. Tooling stabilization:
   - Добавлен `.eslintrc.json`, lint теперь запускается non-interactive.
   - Добавлены минимальные unit тесты для crypto/validation/status transitions.
11. Dependency hardening:
   - `next` и `eslint-config-next` обновлены до `14.2.35`.

## 5) Проверки после фиксов

- `npm install` — OK.
- `npx tsc --noEmit` — OK.
- `npm run lint` — OK.
- `npm run build` — OK.
- `npm test` (unit) — 7/7 PASS.
- `npm run db:generate` — FAIL (Windows lock `EPERM` на `query_engine-windows.dll.node`).
- `npx prisma generate --no-engine` — OK (временный workaround в текущем окружении).

## 6) Почему изменения безопасны

- Изменения локальные и точечные: API контракты не ломались радикально, добавлены alias для обратной совместимости.
- Критичные security правки выполнены на server-side.
- Модель данных Prisma не менялась (без миграций).
- Worker flow сохранен, только добавлены защитные ограничения и recovery.

## 7) Что осталось / ограничения

1. `prisma generate` с engine в этом окружении блокируется системным lock (нужно освободить файл/процесс).
2. Провайдер CryptoBot пока каркасный (`services/providers/cryptobot/client.ts`, TODO), не production интеграция.
3. `npm audit` показывает high advisories, для полного закрытия предлагает переход на Next 16 (breaking).
4. Login throttling in-memory (не распределенный), для multi-instance нужен Redis/edge limiter.
5. Legacy `/api/accounts` и старые docs частично устарели относительно текущей модели `SourceConnection`.

## 8) Следующие шаги (безопасная стратегия)

1. Закрыть operational gap с `prisma generate` (разблокировать engine файл на Windows).
2. Вынести rate limit/throttling в Redis (login + критичные mutation endpoints).
3. Доработать production-ready CryptoBot client (timeouts/retries/error taxonomy/real limit telemetry).
4. Синхронизировать документацию (`docs/PROJECT-STRUCTURE.md`, README sections по legacy accounts).
5. После этого переходить к новым фичам малыми инкрементами.
