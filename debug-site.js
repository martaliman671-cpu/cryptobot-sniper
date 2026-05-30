const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Testing main page...');
  conn.exec('curl -sv https://YOUR_DOMAIN 2>&1 | head -30', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log(o);
      console.log('\n--- Check internal ---');
      conn.exec('curl -sL -w "%{http_code}" http://127.0.0.1:3000', (e2, s2) => {
        let o2 = '';
        s2.on('close', () => { console.log('Internal:', o2); conn.end(); });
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