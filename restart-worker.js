const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Restarting worker with SOCKET_BENCH_LOG=true...');
  
  conn.exec('cd /opt/parsercrypto-panel/app && SOCKET_BENCH_LOG=true pm2 restart parsercrypto-worker', (err, stream) => {
    if (err) { console.error(err); conn.end(); return; }
    let o = '';
    stream.on('close', () => { console.log(o); conn.end(); });
    stream.on('data', d => o += d.toString());
  });
}).on('error', e => console.error(e)).connect({
  host: 'YOUR_SERVER_IP',
  port: 22,
  username: 'root',
  password: 'YOUR_SSH_PASSWORD',
  readyTimeout: 30000
});