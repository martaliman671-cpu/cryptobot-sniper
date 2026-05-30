const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Waiting 20s for socket-bench logs...');
  setTimeout(() => {
    conn.exec('grep "socket-bench" /root/.pm2/logs/parsercrypto-worker-out.log 2>&1 | tail -10', (err, stream) => {
      let o = '';
      stream.on('close', () => { 
        console.log(o || 'No socket-bench logs');
        console.log('\n--- Check live-socket ---');
        conn.exec('grep "live-socket" /root/.pm2/logs/parsercrypto-worker-out.log 2>&1 | tail -5', (e2, s2) => {
          let o2 = '';
          s2.on('close', () => { console.log(o2); conn.end(); });
          s2.on('data', d => process.stdout.write(d));
        });
      });
      stream.on('data', d => process.stdout.write(d));
    });
  }, 20000);
}).on('error', e => console.error(e)).connect({
  host: 'YOUR_SERVER_IP',
  port: 22,
  username: 'root',
  password: 'YOUR_SSH_PASSWORD',
  readyTimeout: 30000
});