const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Waiting 5s for logs...');
  setTimeout(() => {
    conn.exec('tail -15 /root/.pm2/logs/parsercrypto-worker-out.log', (err, stream) => {
      let o = '';
      stream.on('close', () => { console.log(o); conn.end(); });
      stream.on('data', d => process.stdout.write(d));
    });
  }, 5000);
}).on('error', e => console.error(e)).connect({
  host: 'YOUR_SERVER_IP',
  port: 22,
  username: 'root',
  password: 'YOUR_SSH_PASSWORD',
  readyTimeout: 30000
});