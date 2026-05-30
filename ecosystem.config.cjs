module.exports = {
  apps: [
    {
      name: 'parsercrypto-web',
      cwd: '/opt/parsercrypto-panel/app',
      script: 'npm',
      args: 'start -- -p 3015',
      env: {
        NODE_ENV: 'production',
        DATABASE_URL: "postgresql://parsercrypto_app:YOUR_DB_PASSWORD@127.0.0.1:5432/parsercrypto_panel?schema=public",
        NEXTAUTH_URL: "https://YOUR_DOMAIN",
        PANEL_BASE_URL: "https://YOUR_DOMAIN",
        NEXTAUTH_SECRET: "YOUR_NEXTAUTH_SECRET",
        TOKEN_ENCRYPTION_KEY: "YOUR_TOKEN_ENCRYPTION_KEY",
        CRYPTOBOT_BASE_URL: 'https://app.send.tg',
        PLAYWRIGHT_HEADLESS: 'true',
        MOCK_ORDER_INTERVAL_MS: '15000',
        ORDER_EXPIRY_MINUTES: '10',
        REDIS_URL: 'redis://127.0.0.1:6379',
        ENABLE_DOM_CLICK_FALLBACK: 'true'
      },
      out_file: '/opt/parsercrypto-panel/logs/web.out.log',
      error_file: '/opt/parsercrypto-panel/logs/web.err.log',
      time: true,
      max_restarts: 10
    },
    {
      name: 'parsercrypto-worker',
      cwd: '/opt/parsercrypto-panel/app',
      script: 'npm',
      args: 'run worker',
      env: {
        NODE_ENV: 'production',
        DATABASE_URL: "postgresql://parsercrypto_app:YOUR_DB_PASSWORD@127.0.0.1:5432/parsercrypto_panel?schema=public",
        NEXTAUTH_URL: "https://YOUR_DOMAIN",
        PANEL_BASE_URL: "https://YOUR_DOMAIN",
        NEXTAUTH_SECRET: "YOUR_NEXTAUTH_SECRET",
        TOKEN_ENCRYPTION_KEY: "YOUR_TOKEN_ENCRYPTION_KEY",
        CRYPTOBOT_BASE_URL: 'https://app.send.tg',
        PLAYWRIGHT_HEADLESS: 'true',
        MOCK_ORDER_INTERVAL_MS: '15000',
        ORDER_EXPIRY_MINUTES: '10',
        REDIS_URL: 'redis://127.0.0.1:6379',
        ENABLE_DOM_CLICK_FALLBACK: 'true'
      },
      out_file: '/opt/parsercrypto-panel/logs/worker.out.log',
      error_file: '/opt/parsercrypto-panel/logs/worker.err.log',
      time: true,
      max_restarts: 10
    }
  ]
};
