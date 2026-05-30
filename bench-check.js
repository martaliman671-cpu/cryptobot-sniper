const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Getting socket-bench logs...');
  conn.exec('grep "socket-bench" /opt/parsercrypto-panel/logs/worker.out.log 2>&1', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log(o || 'No socket-bench logs');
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