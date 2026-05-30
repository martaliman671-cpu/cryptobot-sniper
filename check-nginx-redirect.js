const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Checking route config...');
  conn.exec('grep -r "return 301" /etc/nginx/sites-available/YOUR_DOMAIN', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log(o || 'No redirect');
      console.log('\n--- Testing direct access ---');
      conn.exec('curl -v https://YOUR_DOMAIN/orders 2>&1 | head -30', (e2, s2) => {
        s2.on('close', () => conn.end());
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