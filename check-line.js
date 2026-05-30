const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Checking line 15-20 of live-browser.ts...');
  conn.exec('sed -n '15,20p' /opt/parsercrypto-panel/app/src/services/providers/cryptobot/live-browser.ts', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log(o);
      console.log('\n--- Checking if const exist ---');
      conn.exec('grep -n "SOCKET_BENCH_LOG = " /opt/parsercrypto-panel/app/src/services/providers/cryptobot/live-browser.ts', (e2, s2) => {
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