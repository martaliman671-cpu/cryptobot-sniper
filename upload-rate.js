const { Client } = require('ssh2');
const fs = require('fs');

const conn = new Client();

conn.on('ready', () => {
  console.log('Uploading live-browser.ts...');
  conn.sftp((err, sftp) => {
    if (err) { console.error(err); conn.end(); return; }
    const read = fs.createReadStream('O:\\Projects\\cursor project\\РїР°СЂСЃРµСЂ РєР±\\src\\services\\providers\\cryptobot\\live-browser.ts');
    const write = sftp.createWriteStream('/opt/parsercrypto-panel/app/src/services/providers/cryptobot/live-browser.ts');
    write.on('close', () => {
      console.log('Uploaded! Restarting...');
      conn.exec('pm2 restart parsercrypto-worker', (e2, s2) => {
        s2.on('close', () => { console.log('Done!'); conn.end(); });
        s2.on('data', d => process.stdout.write(d));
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