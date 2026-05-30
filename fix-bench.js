const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Checking SOCKET_BENCH_LOG declaration on VPS...');
  conn.exec('grep -n "SOCKET_BENCH_LOG" /opt/parsercrypto-panel/app/src/services/providers/cryptobot/live-browser.ts', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log(o);
      console.log('\nIf not found, adding declaration...');
      conn.exec('sed -i "s/const ENABLE_DIRECT_QUEUE_SOCKET = true;/const ENABLE_DIRECT_QUEUE_SOCKET = true;\\nconst SOCKET_BENCH_LOG = false;/" /opt/parsercrypto-panel/app/src/services/providers/cryptobot/live-browser.ts && echo "Fixed!"', (e2, s2) => {
        let o2 = '';
        s2.on('close', () => { console.log(o2); });
        s2.on('data', d => process.stdout.write(d));
      });
      conn.end();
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