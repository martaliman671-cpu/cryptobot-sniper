const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Checking nginx config and logs...');
  conn.exec('tail -20 /var/log/nginx/error.log', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log(o);
      console.log('\n--- Check nginx upstream ---');
      conn.exec('nginx -T 2>&1 | grep -A10 "upstream" | head -20', (e2, s2) => {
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