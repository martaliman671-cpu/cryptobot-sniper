const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Checking web logs...');
  conn.exec('tail -30 /root/.pm2/logs/parsercrypto-web-out.log', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log(o);
      console.log('\n--- Check errors ---');
      conn.exec('tail -10 /root/.pm2/logs/parsercrypto-web-error.log', (e2, s2) => {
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