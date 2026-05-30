const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Finding parsercrypto nginx config...');
  conn.exec('grep -l "parsercrypto" /etc/nginx/sites-* 2>/dev/null', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log(o || 'No parsercrypto config found');
      console.log('\n--- Check sites-enabled ---');
      conn.exec('ls -la /etc/nginx/sites-enabled/', (e2, s2) => {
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