const { Client } = require('ssh2');
const fs = require('fs');

const conn = new Client();

conn.on('ready', () => {
  console.log('Uploading fixed live-browser.ts...');
  conn.sftp((err, sftp) => {
    const read = fs.createReadStream('O:\\Projects\\cursor project\\РїР°СЂСЃРµСЂ РєР±\\src\\services\\providers\\cryptobot\\live-browser.ts');
    const write = sftp.createWriteStream('/opt/parsercrypto-panel/app/src/services/providers/cryptobot/live-browser.ts');
    write.on('close', () => {
      console.log('Uploaded! Restarting...');
      conn.exec('SOCKET_BENCH_LOG=true pm2 restart all', (e, s) => {
        let o = '';
        s.on('close', () => { console.log(o); conn.end(); });
        s.on('data', d => o += d.toString());
      });
    });
    read.pipe(write);
  });
}).on('error', e => console.error(e)).connect({
  host: 'YOUR_SERVER_IP',
  port: 22,
  username: 'root',
  password: 'YOUR_SSH_PASSWORD',
  readyTimeout: 30000
});