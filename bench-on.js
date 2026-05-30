const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Restarting with SOCKET_BENCH_LOG...');
  conn.exec('cd /opt/parsercrypto-panel/app && SOCKET_BENCH_LOG=true pm2 restart parsercrypto-worker', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log(o);
      console.log('Waiting 30s...');
      setTimeout(() => {
        console.log('Checking benchmark...');
        conn.exec('grep "socket-bench" /root/.pm2/logs/parsercrypto-worker-out.log | tail -10', (e2, s2) => {
          s2.on('close', () => { conn.end(); });
          s2.on('data', d => process.stdout.write(d));
        });
      }, 30000);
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