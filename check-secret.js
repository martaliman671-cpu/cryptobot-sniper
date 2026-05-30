const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Checking current NEXTAUTH_SECRET...');
  conn.exec('grep NEXTAUTH_SECRET /opt/parsercrypto-panel/app/.env', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log(o);
      console.log('\n--- Checking original from PM2 ---');
      conn.exec('pm2 jlist | jq ".[0].pm2_env.env.NEXTAUTH_SECRET"', (e2, s2) => {
        let o2 = '';
        s2.on('close', () => { console.log(o2); conn.end(); });
        s2.on('data', d => process.stdout.write(d));
      });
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