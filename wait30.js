const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Waiting 30s for socket-bench logs...');
  setTimeout(() => {
    conn.exec('grep "socket-bench" /opt/parsercrypto-panel/logs/worker.out.log 2>&1 | tail -30', (err, stream) => {
      let o = '';
      stream.on('close', () => { 
        if (!o) {
          console.log('No socket-bench logs found. Checking for errors...');
          conn.exec('tail -30 /opt/parsercrypto-panel/logs/worker.err.log', (e2, s2) => {
            let o2 = '';
            s2.on('close', () => { console.log(o2); conn.end(); });
            s2.on('data', d => process.stdout.write(d));
          });
        } else {
          console.log(o);
          conn.end();
        }
      });
      stream.on('data', d => process.stdout.write(d));
    });
  }, 30000);
}).on('error', e => console.error(e)).connect({
  host: 'YOUR_SERVER_IP',
  port: 22,
  username: 'root',
  password: 'YOUR_SSH_PASSWORD',
  readyTimeout: 30000
});