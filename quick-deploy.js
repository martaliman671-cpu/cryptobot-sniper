const { Client } = require('ssh2');
const fs = require('fs');
const path = require('path');

const conn = new Client();

conn.on('ready', () => {
  console.log('Connected!');
  
  const files = [
    'services/providers/cryptobot/live-browser.ts',
    'services/providers/cryptobot/client.ts',
    'services/cryptobot-ingestion.ts'
  ];
  
  let done = 0;
  
  for (const file of files) {
    const localPath = `O:\\Projects\\cursor project\\РїР°СЂСЃРµСЂ РєР±\\src\\${file}`;
    const remotePath = `/opt/parsercrypto-panel/app/src/${file.replace(/\//g, '/')}`;
    
    if (!fs.existsSync(localPath)) {
      console.log(`Skip: ${file} not found`);
      done++;
      if (done === files.length) conn.end();
      continue;
    }
    
    conn.sftp((err, sftp) => {
      const dir = path.dirname(remotePath);
      conn.exec(`mkdir -p ${dir}`, () => {
        const read = fs.createReadStream(localPath);
        const write = sftp.createWriteStream(remotePath);
        write.on('close', () => {
          console.log(`Uploaded: ${file}`);
          done++;
          if (done === files.length) {
            console.log('Restarting pm2...');
            conn.exec('SOCKET_BENCH_LOG=true pm2 restart all', (e, s) => {
              let o = '';
              s.on('close', () => { console.log(o); conn.end(); });
              s.on('data', d => o += d.toString());
            });
          }
        });
        read.pipe(write);
      });
    });
  }
}).on('error', e => console.error(e)).connect({
  host: 'YOUR_SERVER_IP',
  port: 22,
  username: 'root',
  password: 'YOUR_SSH_PASSWORD',
  readyTimeout: 30000
});