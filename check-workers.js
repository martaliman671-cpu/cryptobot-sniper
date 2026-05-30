const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Getting latest worker output (last 30 lines)...');
  conn.exec('tail -30 /opt/parsercrypto-panel/logs/worker.out.log', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log(o);
      console.log('\n--- Checking for source connections ---');
      conn.exec('grep -E "source=|live-session" /opt/parsercrypto-panel/logs/worker.out.log | tail -10', (e2, s2) => {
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