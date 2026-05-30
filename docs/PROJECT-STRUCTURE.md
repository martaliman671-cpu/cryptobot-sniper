# Структура MVP: панель обработки заявок

## 1. Структура проекта

```
├── prisma/
│   ├── schema.prisma    # Модели: User, Account, IncomingOrder, CaughtOrder, ProcessingAttempt, AuditLog
│   └── seed.ts          # Seed: пользователи и тестовые аккаунты
├── src/
│   ├── app/             # Next.js App Router
│   │   ├── api/         # API routes
│   │   ├── (auth)/      # login, signout
│   │   └── (dashboard)/ # layout + страницы
│   ├── components/      # UI компоненты
│   ├── lib/             # db, auth, crypto, validation
│   ├── services/        # бизнес-логика (accounts, orders, dashboard, ingestion)
│   └── workers/         # ingestion worker (polling + match)
├── docs/
│   └── PROJECT-STRUCTURE.md
├── package.json
├── .env.example
└── README.md
```

## 2. Prisma schema (сущности)

| Модель | Назначение |
|--------|------------|
| **User** | Оператор/админ: name, email, password, role (ADMIN \| OPERATOR \| VIEWER) |
| **Account** | Аккаунт: title, accessTokenEnc, telegramUsername, min/maxAmountFilter, mode (STARTED \| STOPPED \| ANALYSIS), isActive |
| **IncomingOrder** | Сырая заявка: externalOrderId, amount, currency, rawPayload, receivedAt |
| **CaughtOrder** | Заявка в очереди: incomingOrderId, accountId, amount, qrData, qrStatus, status, operatorId, comment |
| **ProcessingAttempt** | Лог попытки: accountId, attemptType, result, errorCode, errorMessage |
| **AuditLog** | Аудит действий пользователя |

## 3. Список страниц (UI)

| Путь | Описание |
|------|----------|
| `/login` | Вход |
| `/` | Dashboard (KPI, статус, последние ошибки, превью Caught Orders) |
| `/accounts` | Таблица аккаунтов + форма создания/редактирования |
| `/accounts/[id]` | Детали аккаунта (настройки, метрики, Advanced Settings) |
| `/orders` | Очередь Caught Orders QR (карточки/таблица, действия) |
| `/orders/[id]` | Детали заявки (QR, сумма, кнопки статусов) |
| `/analytics` | Графики дохода, ошибок, последние попытки |
| `/logs` | Журнал логов с фильтрами |

## 4. Список API endpoints

### Accounts
- `GET /api/accounts` — список
- `POST /api/accounts` — создание
- `PATCH /api/accounts/[id]` — обновление
- `DELETE /api/accounts/[id]` — удаление
- `POST /api/accounts/[id]/start` — режим Start
- `POST /api/accounts/[id]/stop` — режим Stop
- `POST /api/accounts/[id]/analysis` — режим Analysis

### Orders
- `GET /api/orders` — входящие заявки (опционально)
- `GET /api/orders/[id]` — одна входящая
- `GET /api/caught-orders` — очередь
- `GET /api/caught-orders/[id]` — одна заявка
- `POST /api/caught-orders/[id]/claim` — взять в работу
- `POST /api/caught-orders/[id]/mark-paid` — отметить оплачено
- `POST /api/caught-orders/[id]/mark-success` — успех
- `POST /api/caught-orders/[id]/mark-failed` — ошибка
- `POST /api/caught-orders/[id]/cancel` — отмена

### Dashboard
- `GET /api/dashboard/summary` — KPI (Successful, Attempts, Total, Caught count, Income, Income 24h/1d/2d)
- `GET /api/dashboard/income-chart` — доход по дням
- `GET /api/dashboard/errors-chart` — ошибки по кодам
- `GET /api/dashboard/recent-attempts` — последние попытки

### Logs
- `GET /api/logs` — журнал с фильтрами (account, period, status, errorCode)

### Auth
- NextAuth: `/api/auth/[...nextauth]` (credentials + session)

## 5. Ключевые server-side сервисы

| Сервис | Файл | Назначение |
|--------|------|------------|
| **Prisma** | `lib/db.ts` | Singleton клиент БД |
| **Auth** | `lib/auth.ts` | getServerSession, проверка ролей |
| **Crypto** | `lib/crypto.ts` | Шифрование/дешифрование access token |
| **AccountService** | `services/accounts.ts` | CRUD, start/stop/analysis, маскирование токена |
| **OrderService** | `services/orders.ts` | CaughtOrders CRUD, claim, mark-paid/success/failed/cancel |
| **DashboardService** | `services/dashboard.ts` | Агрегаты KPI, графики дохода/ошибок, recent attempts |
| **LogService** | `services/logs.ts` | AuditLog + выборка ProcessingAttempt с фильтрами |
| **IngestionService** | `services/ingestion.ts` | Получение заявок (mock/API), дедупликация, матчинг с аккаунтами, создание CaughtOrder, логирование попыток |
| **Worker** | `workers/ingestion-worker.ts` | Цикл polling + вызов IngestionService (или BullMQ job) |

Дальше: поэтапная реализация кода (lib → API → services → worker → UI).
