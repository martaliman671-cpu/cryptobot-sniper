const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Starting worker correctly...');
  
  // Use ecosystem config or direct npm run worker
  conn.exec('cd /opt/parsercrypto-panel/app && pm2 delete parsercrypto-worker; pm2 start npm --name parsercrypto-worker -- run worker', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log(o);
      console.log('Waiting 15s for startup...');
      setTimeout(() => {
        console.log('Checking log...');
        conn.exec('tail -20 /opt/parsercrypto-panel/logs/worker.out.log', (e2, s2) => {
          let o2 = '';
          s2.on('close', () => { console.log(o2); conn.end(); });
          s2.on('data', d => process.stdout.write(d));
        });
      }, 15000);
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