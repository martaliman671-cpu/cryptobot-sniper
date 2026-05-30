const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Hard clean and rebuild...');
  conn.exec('cd /opt/parsercrypto-panel/app && pkill -9 node; rm -rf .next node_modules/.cache', (err, stream) => {
    stream.on('close', () => {
      console.log('Cleaned. Now building...');
      conn.exec('cd /opt/parsercrypto-panel/app && npm run build', (e2, s2) => {
        let o2 = '';
        s2.on('close', () => {
          console.log('Built. Starting...');
          conn.exec('pm2 start npm --name parsercrypto-web -- start', (e3, s3) => {
            s3.on('close', () => {
              console.log('Done! Try site now.');
              conn.end();
            });
            s3.on('data', d => console.log(d.toString()));
          });
        });
        s2.on('data', d => console.log(d.toString()));
      });
    });
    stream.on('data', d => console.log(d.toString()));
  });
}).on('error', e => console.error(e)).connect({
  host: 'YOUR_SERVER_IP',
  port: 22,
  username: 'root',
  password: 'YOUR_SSH_PASSWORD',
  readyTimeout: 30000
});