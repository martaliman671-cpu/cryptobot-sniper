const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Starting in dev mode...');
  conn.exec('cd /opt/parsercrypto-panel/app && npm run dev', (err, stream) => {
    stream.on('data', d => process.stdout.write(d));
    stream.on('close', () => console.log('Stopped'));
  });
}).on('error', e => console.error(e)).connect({
  host: 'YOUR_SERVER_IP',
  port: 22,
  username: 'root',
  password: 'YOUR_SSH_PASSWORD',
  readyTimeout: 30000
});