const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Waiting 5s for web to start...');
  setTimeout(() => {
    conn.exec('curl -s -o /dev/null -w "%{http_code}" http://localhost:3000', (err, stream) => {
      let o = '';
      stream.on('close', () => { 
        console.log('HTTP code:', o);
        console.log('Checking external:');
        conn.exec('curl -s -o /dev/null -w "%{http_code}" https://YOUR_DOMAIN', (e2, s2) => {
          let o2 = '';
          s2.on('close', () => { console.log('External HTTP:', o2); conn.end(); });
          s2.on('data', d => process.stdout.write(d));
        });
      });
      stream.on('data', d => process.stdout.write(d));
    });
  }, 5000);
}).on('error', e => console.error(e)).connect({
  host: 'YOUR_SERVER_IP',
  port: 22,
  username: 'root',
  password: 'YOUR_SSH_PASSWORD',
  readyTimeout: 30000
});