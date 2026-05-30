const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Stopping worker and starting manually to see output...');
  
  conn.exec('cd /opt/parsercrypto-panel/app && SOCKET_BENCH_LOG=true npm run worker 2>&1 &', (err, stream) => {
    let o = '';
    stream.on('close', () => { console.log(o); });
    stream.on('data', d => process.stdout.write(d));
    
    // Wait 30s then check logs
    setTimeout(() => {
      console.log('\nChecking logs...');
      conn.exec('grep "socket-bench" /opt/parsercrypto-panel/logs/worker.out.log 2>&1 | tail -10 || echo "Not found in file"', (e2, s2) => {
        let o2 = '';
        s2.on('close', () => { 
          console.log(o2);
          // Also check stderr
          conn.exec('tail -20 /opt/parsercrypto-panel/logs/worker.err.log', (e3, s3) => {
            let o3 = '';
            s3.on('close', () => { console.log(o3); conn.end(); });
            s3.on('data', d => process.stdout.write(d));
          });
        });
        s2.on('data', d => process.stdout.write(d));
      });
    }, 30000);
  });
  
}).on('error', e => console.error(e)).connect({
  host: 'YOUR_SERVER_IP',
  port: 22,
  username: 'root',
  password: 'YOUR_SSH_PASSWORD',
  readyTimeout: 30000
});