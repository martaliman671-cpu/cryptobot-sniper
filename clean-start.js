const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Killing orphan and starting web...');
  conn.exec('kill -9 4171196', (err, stream) => {
    stream.on('close', () => {
      setTimeout(() => {
        conn.exec('pm2 start npm --name parsercrypto-web -- start', (e2, s2) => {
          s2.on('close', () => {
            console.log('Web started');
            conn.end();
          });
          s2.on('data', d => process.stdout.write(d));
        });
      }, 2000);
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