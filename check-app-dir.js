const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Checking built pages...');
  conn.exec('ls -la /opt/parsercrypto-panel/app/.next/server/app/', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log(o || 'Not found');
      console.log('\n--- Check app dir ---');
      conn.exec('ls /opt/parsercrypto-panel/app/src/app/', (e2, s2) => {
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