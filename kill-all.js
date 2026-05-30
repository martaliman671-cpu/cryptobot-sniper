const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Checking port 3000...');
  conn.exec('ss -tlnp | grep 3000', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log(o || 'Nothing on 3000');
      console.log('\n--- Killing all node processes ---');
      conn.exec('pkill -9 node; sleep 2; pm2 start npm --name parsercrypto-web -- start', (e2, s2) => {
        s2.on('close', () => {
          setTimeout(() => {
            conn.exec('ss -tlnp | grep 3000', (e3, s3) => {
              s3.on('close', () => conn.end());
              s3.on('data', d => process.stdout.write(d));
            });
          }, 3000);
        });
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