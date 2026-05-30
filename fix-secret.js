const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Fixing NEXTAUTH_SECRET in .env...');
  conn.exec('echo \'NEXTAUTH_SECRET="YOUR_NEXTAUTH_SECRET"\' > /opt/parsercrypto-panel/app/.env.tmp && cat /opt/parsercrypto-panel/app/.env.tmp /opt/parsercrypto-panel/app/.env > /opt/parsercrypto-panel/app/.env.new && mv /opt/parsercrypto-panel/app/.env.new /opt/parsercrypto-panel/app/.env', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log('Fixed! Checking...');
      conn.exec('grep NEXTAUTH_SECRET /opt/parsercrypto-panel/app/.env', (e2, s2) => {
        s2.on('close', () => {
          console.log('Restarting web...');
          conn.exec('pm2 restart parsercrypto-web', (e3, s3) => {
            s3.on('close', () => { console.log('Done!'); conn.end(); });
            s3.on('data', d => process.stdout.write(d));
          });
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