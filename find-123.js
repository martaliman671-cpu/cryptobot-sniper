const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Looking for order "123" in logs...');
  conn.exec('grep "123" /root/.pm2/logs/parsercrypto-worker-out.log 2>&1 | tail -20', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log(o);
      console.log('\n--- Getting source connection ID for "123" ---');
      // Find source connection with title "123"
      conn.exec('grep -E "title.*123" /root/.pm2/logs/parsercrypto-worker-out.log 2>&1 | head -5', (e2, s2) => {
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