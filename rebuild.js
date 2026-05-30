const { Client } = require('ssh2');
const fs = require('fs');

const conn = new Client();

conn.on('ready', () => {
  console.log('Rebuilding and restarting...');
  conn.exec('cd /opt/parsercrypto-panel/app && npm run build 2>&1 | tail -30', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log(o);
      console.log('\nRestarting...');
      conn.exec('pm2 restart all', (e2, s2) => {
        s2.on('close', () => { console.log('Done!'); conn.end(); });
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