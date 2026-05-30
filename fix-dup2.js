const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Fixing duplicate line...');
  conn.exec('sed -i "/^const SOCKET_BENCH_LOG = process.env.SOCKET_BENCH_LOG/d" /opt/parsercrypto-panel/app/src/services/providers/cryptobot/live-browser.ts', (err, stream) => {
    if (err) { console.error(err); conn.end(); return; }
    let o = '';
    stream.on('close', () => { 
      console.log('Removed duplicate. Restarting...');
      conn.exec('pm2 restart parsercrypto-worker', (e2, s2) => {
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