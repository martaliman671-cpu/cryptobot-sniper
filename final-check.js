const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Waiting 30s for socket logs...');
  setTimeout(() => {
    console.log('Checking socket-bench logs...');
    conn.exec('grep "socket-bench" /root/.pm2/logs/parsercrypto-worker-out.log | tail -10', (err, stream) => {
      let o = '';
      stream.on('close', () => { 
        console.log(o || 'No socket-bench logs');
        console.log('\n--- Checking live-socket ---');
        conn.exec('grep "live-socket" /root/.pm2/logs/parsercrypto-worker-out.log | tail -5', (e2, s2) => {
          let o2 = '';
          s2.on('close', () => { 
            console.log(o2 || 'No live-socket logs');
            console.log('\n--- Check error ---');
            conn.exec('tail -5 /root/.pm2/logs/parsercrypto-worker-error.log', (e3, s3) => {
              s3.on('close', () => { conn.end(); });
              s3.on('data', d => process.stdout.write(d));
            });
          });
          s2.on('data', d => process.stdout.write(d));
        });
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