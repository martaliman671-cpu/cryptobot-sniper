const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Waiting 30s for socket logs...');
  setTimeout(() => {
    conn.exec('grep -E "socket-bench|live-socket|live-queue" /root/.pm2/logs/parsercrypto-worker-out.log 2>&1 | tail -20', (err, stream) => {
      let o = '';
      stream.on('close', () => { 
        console.log(o || 'No socket logs found');
        conn.end();
      });
      stream.on('data', d => process.stdout.write(d));
    });
  }, 30000);
}).on('error', e => console.error(e)).connect({
  host: 'YOUR_SERVER_IP',
  port: 22,
  username: 'root',
  password: 'YOUR_SSH_PASSWORD',
  readyTimeout: 30000
});