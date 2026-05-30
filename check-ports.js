const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Checking ports and nginx config...');
  conn.exec('ss -tlnp | grep -E "3000|443"', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log(o);
      console.log('\n--- Check nginx proxy config ---');
      conn.exec('cat /etc/nginx/sites-enabled/default | grep -A5 "proxy"', (e2, s2) => {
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