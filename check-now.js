const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Getting latest stderr (after restart)...');
  conn.exec('tail -5 /opt/parsercrypto-panel/logs/worker.err.log 2>&1', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log(o);
      if (o.includes('Transform') || o.includes('ERROR')) {
        console.log('Still has errors. Fixing properly...');
        conn.exec('grep -n "SOCKET_BENCH_LOG" /opt/parsercrypto-panel/app/src/services/providers/cryptobot/live-browser.ts', (e2, s2) => {
          let o2 = '';
          s2.on('close', () => { console.log(o2); conn.end(); });
          s2.on('data', d => process.stdout.write(d));
        });
      } else {
        console.log('Good! Getting socket-bench logs...');
        conn.exec('grep "socket-bench" /opt/parsercrypto-panel/logs/worker.out.log | tail -20', (e2, s2) => {
          let o2 = '';
          s2.on('close', () => { 
            if (!o2) console.log('No bench logs yet');
            else console.log(o2);
            conn.end(); 
          });
          s2.on('data', d => process.stdout.write(d));
        });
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