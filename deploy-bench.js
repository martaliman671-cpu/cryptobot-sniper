const { Client } = require('ssh2');
const fs = require('fs');
const path = require('path');

const conn = new Client();

const VPS_HOST = 'YOUR_SERVER_IP';
const VPS_USER = 'root';
const VPS_PASS = 'YOUR_SSH_PASSWORD';
const LOCAL_DIR = 'O:\\Projects\\cursor project\\РїР°СЂСЃРµСЂ РєР±\\src';
const REMOTE_DIR = '/opt/parsercrypto-panel/app/src';

function getFiles(dir, base = '') {
  const files = [];
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const relativePath = base ? path.join(base, entry.name) : entry.name;
      if (entry.isDirectory()) {
        files.push(...getFiles(path.join(dir, entry.name), relativePath));
      } else {
        files.push(relativePath);
      }
    }
  } catch (e) {}
  return files;
}

console.log('Scanning src files...');
const files = getFiles(LOCAL_DIR);
console.log(`Found ${files.length} files to upload`);

conn.on('ready', () => {
  console.log('Connected! Uploading...');
  
  conn.sftp((err, sftp) => {
    if (err) { console.error('SFTP error:', err); conn.end(); return; }
    
    let currentIndex = 0;
    let uploaded = 0;
    
    const uploadNext = () => {
      if (currentIndex >= files.length) {
        console.log(`\nUploaded ${uploaded} files`);
        
        console.log('Setting SOCKET_BENCH_LOG and restarting...');
        conn.exec(`cd /opt/parsercrypto-panel/app && SOCKET_BENCH_LOG=true pm2 restart all`, (err2, stream2) => {
          let out = '';
          stream2.on('close', () => { console.log(out); conn.end(); });
          stream2.on('data', (d) => { out += d.toString(); process.stdout.write(d); });
        });
        return;
      }
      
      const file = files[currentIndex];
      const localPath = path.join(LOCAL_DIR, file);
      const remotePath = `${REMOTE_DIR}/${file.replace(/\\/g, '/')}`;
      const remoteDir = path.dirname(remotePath);
      
      conn.exec(`mkdir -p ${remoteDir}`, () => {
        const readStream = fs.createReadStream(localPath);
        const writeStream = sftp.createWriteStream(remotePath);
        
        writeStream.on('close', () => {
          uploaded++;
          if (uploaded % 20 === 0 || currentIndex === files.length - 1) {
            console.log(`Progress: ${uploaded}/${files.length}`);
          }
          currentIndex++;
          uploadNext();
        });
        
        writeStream.on('error', () => { currentIndex++; uploadNext(); });
        readStream.pipe(writeStream);
      });
    };
    uploadNext();
  });
  
}).on('error', (err) => {
  console.error('Connection error:', err);
}).connect({
  host: VPS_HOST,
  port: 22,
  username: VPS_USER,
  password: VPS_PASS,
  readyTimeout: 30000
});