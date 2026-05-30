const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Setting env var in PM2 and restarting...');
  
  // Update env and restart
  conn.exec('cd /opt/parsercrypto-panel/app && pm2 stop parsercrypto-worker && SOCKET_BENCH_LOG=true pm2 start parsercrypto-worker -- npm -- run worker', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log(o);
      console.log('Waiting 20s...');
      setTimeout(() => {
        console.log('Checking socket-bench...');
        conn.exec('grep "socket-bench" /opt/parsercrypto-panel/logs/worker.out.log | tail -5', (e2, s2) => {
          let o2 = '';
          s2.on('close', () => { 
            if (!o2) {
              console.log('No bench. Check live-socket:');
              conn.exec('grep "live-socket" /opt/parsercrypto-panel/logs/worker.out.log | tail -5', (e3, s3) => {
                let o3 = '';
                s3.on('close', () => { console.log(o3); conn.end(); });
                s3.on('data', d => process.stdout.write(d));
              });
            } else {
              console.log(o2);
              conn.end();
            }
          });
          s2.on('data', d => process.stdout.write(d));
        });
      }, 20000);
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