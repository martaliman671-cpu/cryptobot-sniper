const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Looking for take attempts per order...');
  conn.exec('grep "takeRequestId=" /root/.pm2/logs/parsercrypto-worker-out.log | head -20', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log(o);
      console.log('\n--- Counting unique takeRequestId per order ---');
      conn.exec('grep -oP "takeRequestId=\\K[a-z0-9]+" /root/.pm2/logs/parsercrypto-worker-out.log | sort | uniq -c | sort -rn | head -10', (e2, s2) => {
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