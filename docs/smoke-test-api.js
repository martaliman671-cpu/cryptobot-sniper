/**
 * Минимальная проверка API: без cookie ожидаем 401, с cookie — 200 на разрешённые эндпоинты.
 * Запуск: node docs/smoke-test-api.js [BASE_URL] [SESSION_COOKIE]
 * Пример с cookie (скопировать из браузера после входа):
 *   node docs/smoke-test-api.js http://localhost:3000 "next-auth.session-token=..."
 *
 * Без аргументов: BASE_URL=http://localhost:3000, без cookie — проверяем только 401.
 */

const BASE = process.argv[2] || "http://localhost:3000";
const COOKIE = process.argv[3] || null;

const endpoints = [
  { method: "GET", path: "/api/dashboard/summary", name: "dashboard/summary" },
  { method: "GET", path: "/api/caught-orders", name: "caught-orders" },
  { method: "GET", path: "/api/source-connections", name: "source-connections" },
  { method: "GET", path: "/api/logs", name: "logs" },
];

async function fetchOne(method, path) {
  const url = BASE + path;
  const headers = { "Content-Type": "application/json" };
  if (COOKIE) headers["Cookie"] = COOKIE;
  const res = await fetch(url, { method, headers });
  return { status: res.status, ok: res.ok };
}

async function main() {
  console.log("Base URL:", BASE);
  console.log("Cookie:", COOKIE ? "set" : "not set (expect 401 for protected routes)\n");

  let failed = 0;
  for (const { method, path, name } of endpoints) {
    const { status, ok } = await fetchOne(method, path);
    const expect = COOKIE ? "2xx" : "401";
    const pass = COOKIE ? ok : status === 401;
    if (!pass) failed++;
    console.log(`${pass ? "✓" : "✗"} ${name} → ${status} (expected ${expect})`);
  }

  if (COOKIE) {
    const adminEndpoints = [
      { method: "GET", path: "/api/admin/workspaces", name: "admin/workspaces" },
    ];
    console.log("");
    for (const { method, path, name } of adminEndpoints) {
      const { status, ok } = await fetchOne(method, path);
      const pass = ok || status === 403;
      if (!pass) failed++;
      console.log(`${pass ? "✓" : "✗"} ${name} → ${status}`);
    }
  }

  console.log("\n" + (failed === 0 ? "All checks passed." : failed + " check(s) failed."));
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
