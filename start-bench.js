const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Setting env and restarting worker...');
  conn.exec('cd /opt/parsercrypto-panel/app && pm2 stop parsercrypto-worker && SOCKET_BENCH_LOG=true pm2 start --name parsercrypto-worker -- npm -- run worker', (err, stream) => {
    if (err) { console.error(err); conn.end(); return; }
    let o = '';
    stream.on('close', () => { console.log(o); conn.end(); });
    stream.on('data', d => process.stdout.write(d));
  });
}).on('error', e => console.error(e)).connect({
  host: 'YOUR_SERVER_IP',
  port: 22,
  username: 'root',
  password: 'YOUR_SSH_PASSWORD',
  readyTimeout: 30000
});