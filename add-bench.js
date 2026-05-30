const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Adding SOCKET_BENCH_LOG declaration...');
  
  // Check if declaration exists, if not add it after ENABLE_DIRECT_QUEUE_SOCKET
  conn.exec('grep -q "const SOCKET_BENCH_LOG" /opt/parsercrypto-panel/app/src/services/providers/cryptobot/live-browser.ts && echo "Exists" || echo "Adding..."', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      if (o.includes('Adding')) {
        conn.exec('sed -i "s/const ENABLE_DIRECT_QUEUE_SOCKET = true;/const ENABLE_DIRECT_QUEUE_SOCKET = true;\\nconst SOCKET_BENCH_LOG = false;/" /opt/parsercrypto-panel/app/src/services/providers/cryptobot/live-browser.ts', (e2, s2) => {
          let o2 = '';
          s2.on('close', () => { 
            console.log('Added. Verifying...');
            conn.exec('grep "SOCKET_BENCH_LOG" /opt/parsercrypto-panel/app/src/services/providers/cryptobot/live-browser.ts | head -3', (e3, s3) => {
              let o3 = '';
              s3.on('close', () => { console.log(o3); conn.end(); });
              s3.on('data', d => process.stdout.write(d));
            });
          });
          s2.on('data', d => process.stdout.write(d));
        });
      } else {
        console.log(o);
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