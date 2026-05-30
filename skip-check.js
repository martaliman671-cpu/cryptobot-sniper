const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Checking for SKIP logs...');
  conn.exec('grep "SKIP_MAX_ATTEMPTS" /root/.pm2/logs/parsercrypto-worker-out.log | tail -10', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log(o || 'No skip logs yet');
      console.log('\n--- Check new run ---');
      conn.exec('tail -10 /root/.pm2/logs/parsercrypto-worker-out.log', (e2, s2) => {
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