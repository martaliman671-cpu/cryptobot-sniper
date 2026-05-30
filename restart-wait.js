const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Restarting worker and waiting 60s for logs...');
  conn.exec('pm2 restart parsercrypto-worker', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log(o);
      console.log('Waiting 60s...');
      setTimeout(() => {
        console.log('Checking socket-bench logs...');
        conn.exec('grep "socket-bench" /opt/parsercrypto-panel/logs/worker.out.log | tail -20', (e2, s2) => {
          let o2 = '';
          s2.on('close', () => { 
            if (!o2) console.log('No bench logs. Getting latest worker output...');
            else console.log(o2);
            conn.end(); 
          });
          s2.on('data', d => process.stdout.write(d));
        });
      }, 60000);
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