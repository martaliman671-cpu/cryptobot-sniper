const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Checking if WebSocket is enabled...');
  conn.exec('grep "ENABLE_DIRECT_QUEUE_SOCKET" /opt/parsercrypto-panel/app/src/services/providers/cryptobot/live-browser.ts', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log(o);
      console.log('\nChecking for any socket events:');
      conn.exec('grep "socket" /root/.pm2/logs/parsercrypto-worker-out.log | tail -20', (e2, s2) => {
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