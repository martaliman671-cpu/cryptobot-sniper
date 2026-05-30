const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Checking and adding SOCKET_BENCH_LOG...');
  conn.exec('grep "const SOCKET_BENCH_LOG" /opt/parsercrypto-panel/app/src/services/providers/cryptobot/live-browser.ts', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log(o || 'Not found');
      if (!o.includes('const SOCKET_BENCH_LOG')) {
        console.log('Adding declaration manually...');
        conn.exec('cd /opt/parsercrypto-panel/app/src/services/providers/cryptobot && sed -i "16a const SOCKET_BENCH_LOG = false;" live-browser.ts', (e2, s2) => {
          s2.on('close', () => { 
            console.log('Restarting worker...');
            conn.exec('pm2 restart parsercrypto-worker', (e3, s3) => {
              s3.on('close', () => { console.log('Done!'); conn.end(); });
              s3.on('data', d => process.stdout.write(d));
            });
          });
          s2.on('data', d => process.stdout.write(d));
        });
      } else {
        conn.end();
      }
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