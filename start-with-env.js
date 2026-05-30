const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Getting DATABASE_URL from web worker env...');
  
  // Get DATABASE_URL from web worker env which is working
  conn.exec('cd /opt/parsercrypto-panel/app && pm2 delete parsercrypto-worker; DATABASE_URL="postgresql://parsercrypto_app:YOUR_DB_PASSWORD@127.0.0.1:5432/parsercrypto_panel?schema=public" NEXTAUTH_URL="https://YOUR_DOMAIN" PANEL_BASE_URL="https://YOUR_DOMAIN" NEXTAUTH_SECRET="YOUR_NEXTAUTH_SECRET" TOKEN_ENCRYPTION_KEY="YOUR_TOKEN_ENCRYPTION_KEY" CRYPTOBOT_BASE_URL="https://app.send.tg" PLAYWRIGHT_HEADLESS="true" MOCK_ORDER_INTERVAL_MS="15000" ORDER_EXPIRY_MINUTES="10" REDIS_URL="redis://127.0.0.1:6379" ENABLE_DOM_CLICK_FALLBACK="true" pm2 start npm --name parsercrypto-worker -- run worker', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log(o);
      console.log('Waiting 10s for startup...');
      setTimeout(() => {
        conn.exec('tail -20 /root/.pm2/logs/parsercrypto-worker-out.log', (e2, s2) => {
          let o2 = '';
          s2.on('close', () => { console.log(o2); conn.end(); });
          s2.on('data', d => process.stdout.write(d));
        });
      }, 10000);
    });
    stream.on('data', d => process.stdout.write(d));
  });
}).on('error', e => console.error(e)).connect({
  host: 'YOUR_SERVER_IP',
  port: 22,
  username: 'root',
  password: 'YOUR_SSH_PASSWORD',
  readyTimeout: 30000
});