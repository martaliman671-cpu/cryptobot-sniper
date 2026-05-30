const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Getting stderr logs...');
  conn.exec('tail -80 /opt/parsercrypto-panel/logs/worker.err.log 2>&1', (err, stream) => {
    if (err) { console.error(err); conn.end(); return; }
    stream.on('close', () => { conn.end(); });
    stream.on('data', d => process.stdout.write(d));
  });
}).on('error', e => console.error(e)).connect({
  host: 'YOUR_SERVER_IP',
  port: 22,
  username: 'root',
  password: 'YOUR_SSH_PASSWORD',
  readyTimeout: 30000
});