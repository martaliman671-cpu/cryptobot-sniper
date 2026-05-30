const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Counting requests for order 123...');
  conn.exec('grep "title=\"123\"" /root/.pm2/logs/parsercrypto-worker-out.log 2>&1 | wc -l', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log('Total attempts for order 123:', o.trim());
      conn.end();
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