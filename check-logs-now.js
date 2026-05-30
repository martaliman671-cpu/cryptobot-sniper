const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Getting worker stderr (errors)...');
  conn.exec('tail -30 /opt/parsercrypto-panel/logs/worker.err.log 2>&1', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log(o);
      if (o.includes('Error') || o.includes('error')) {
        console.log('\n--- FOUND ERRORS ---');
      } else {
        console.log('\n--- Getting recent OUTPUT ---');
        conn.exec('tail -20 /opt/parsercrypto-panel/logs/worker.out.log', (e2, s2) => {
          let o2 = '';
          s2.on('close', () => { console.log(o2); conn.end(); });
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