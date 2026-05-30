const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Reading parsercrypto nginx config...');
  conn.exec('cat /etc/nginx/sites-available/YOUR_DOMAIN', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log(o);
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