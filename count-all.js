const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Counting take attempts...');
  conn.exec('grep -c "phase=ATTEMPT_START" /root/.pm2/logs/parsercrypto-worker-out.log', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log('Total take attempts:', o.trim());
      console.log('\nCounting rate limit responses...');
      conn.exec('grep -c "RATE_LIMIT" /root/.pm2/logs/parsercrypto-worker-out.log', (e2, s2) => {
        let o2 = '';
        s2.on('close', () => { 
          console.log('Rate limit hits:', o2.trim());
          conn.end();
        });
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