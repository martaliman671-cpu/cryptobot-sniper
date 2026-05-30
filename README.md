# Cryptobot Sniper — P2C панель приёма заказов

Полностак веб-панель для обработки заказов из CryptoBot mini-app. Real-time очередь заказов через WebSocket/SSE, мультитенантность (workspace-based), ролевая модель (SUPER_ADMIN / WORKER), аналитика и логи.

## Stack

- **Frontend:** Next.js 14 (App Router), TypeScript, Tailwind CSS, React Query
- **Backend:** Next.js API Routes, Prisma ORM
- **DB:** PostgreSQL
- **Realtime:** Server-Sent Events + Socket.IO
- **Auth:** NextAuth (credentials, JWT, роли + workspaceId)
- **Workers:** Node.js фоновые процессы для синхронизации с CryptoBot API

## Features

- **Real-time очередь заказов** — новые заказы появляются мгновенно без перезагрузки страницы
- **Мультитенантность** — изолированные workspace с собственными подключениями, заказами и аналитикой
- **Ролевая модель** — SUPER_ADMIN (глобальный доступ) и WORKER (только свой workspace)
- **CryptoBot интеграция** — захват заказов через токены подключений, лайв-браузер
- **Аналитика** — KPI, доход по дням, ошибки по кодам, конверсия
- **Дашборд** — пульс системы, метрики, последние ошибки
- **Логи** — журнал всех попыток с фильтрацией по workspace/source/результату

## Quick start

```bash
# 1. Установка зависимостей
npm install

# 2. Настройка окружения
cp .env.example .env
# Заполните DATABASE_URL, NEXTAUTH_SECRET, TOKEN_ENCRYPTION_KEY

# 3. База данных
npx prisma generate
npx prisma db push
npx prisma db seed

# 4. Запуск веб-сервера
npm run dev
# Откройте http://localhost:3000

# 5. Запуск воркера (отдельный терминал)
npm run worker
```

После seed доступны учётные записи:
- **SUPER_ADMIN:** `admin@example.com` / `admin123`
- **WORKER:** `worker@example.com` / `worker123`

## Environment variables

См. `.env.example`. Обязательные:
- `DATABASE_URL` — подключение к PostgreSQL
- `NEXTAUTH_SECRET` — секрет NextAuth (например `openssl rand -base64 32`)
- `TOKEN_ENCRYPTION_KEY` — 64 hex-символа (32 байта, `openssl rand -hex 32`)

## Project structure

```
├── src/
│   ├── app/          # Next.js App Router (pages + API routes)
│   ├── components/   # React компоненты
│   ├── lib/          # Утилиты, auth config, crypto
│   ├── services/     # CryptoBot интеграция, воркеры
│   └── workers/      # Фоновые обработчики
├── prisma/           # Schema + миграции
├── scripts/          # Вспомогательные скрипты
├── public/           # Статика (звуки, иконки)
└── docs/             # Документация
```

## API endpoints

- `POST /api/auth/...` — NextAuth аутентификация
- `GET /api/dashboard/summary` — метрики дашборда
- `GET/POST /api/source-connections` — управление подключениями
- `GET /api/orders/stream` — SSE real-time поток заказов
- `GET /api/caught-orders` — список заказов
- `GET/POST /api/admin/workspaces` — управление workspace (SUPER_ADMIN)
- `GET /api/analytics/*` — аналитика

## Screens

| Route | Description |
|-------|-------------|
| `/` | Dashboard: метрики, подключения, последние ошибки |
| `/admin` | Админка: workspaces, сотрудники, подписки |
| `/source-connections` | Подключения CryptoBot: токены, статус, стоп/старт |
| `/orders` | Очередь заказов в реальном времени |
| `/orders/[id]` | Детали заказа: взять в работу, оплата, успех |
| `/analytics` | KPI, доход, конверсия, ошибки |
| `/logs` | Журнал попыток с фильтрами |

## License

MIT

---

*Никакие настоящие секреты, IP-адреса или домены не включены в этот репозиторий. Все credentials заменены на placeholders.*
