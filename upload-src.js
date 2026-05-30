const { Client } = require('ssh2');
const fs = require('fs');
const path = require('path');

const conn = new Client();

const VPS_HOST = 'YOUR_SERVER_IP';
const VPS_USER = 'root';
const VPS_PASS = 'YOUR_SSH_PASSWORD';
const LOCAL_DIR = 'O:\\Projects\\cursor project\\РїР°СЂСЃРµСЂ РєР±\\src';
const REMOTE_DIR = '/opt/parsercrypto-panel/app/src';

const EXCLUDE = ['node_modules', '.git'];

function getFiles(dir, base = '') {
  const files = [];
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    
    for (const entry of entries) {
      const relativePath = path.join(base, entry.name);
      
      if (EXCLUDE.some(e => entry.name === e || relativePath.includes(e))) {
        continue;
      }
      
      if (entry.isDirectory()) {
        files.push(...getFiles(path.join(dir, entry.name), relativePath));
      } else {
        files.push(relativePath);
      }
    }
  } catch (e) {
    console.error('Error scanning:', e);
  }
  return files;
}

console.log('Scanning src files...');
const files = getFiles(LOCAL_DIR);
console.log(`Found ${files.length} files to upload`);

conn.on('ready', () => {
  console.log('Connected! Creating directories and uploading files...');
  
  conn.sftp((err, sftp) => {
    if (err) {
      console.error('SFTP error:', err);
      conn.end();
      return;
    }
    
    let uploaded = 0;
    let failed = 0;
    let currentIndex = 0;
    
    const uploadNext = () => {
      if (currentIndex >= files.length) {
        console.log(`\nUploaded ${uploaded} files, ${failed} failed`);
        
        console.log('Running build...');
        conn.exec(`cd /opt/parsercrypto-panel/app && npm run build 2>&1`, (err, stream) => {
          if (err) {
            console.error('Build error:', err);
            conn.end();
            return;
          }
          
          let output = '';
          stream.on('close', (code) => {
            console.log('Build finished, code:', code);
            
            console.log('Restarting pm2...');
            conn.exec('pm2 restart all', (err2, stream2) => {
              let output2 = '';
              stream2.on('close', () => {
                console.log('Restart output:', output2);
                console.log('DONE!');
                conn.end();
              });
              stream2.on('data', (data) => {
                output2 += data.toString();
                process.stdout.write(data);
              });
            });
          });
          
          stream.on('data', (data) => {
            output += data.toString();
            process.stdout.write(data);
          });
          
          stream.stderr.on('data', (data) => {
            process.stderr.write(data);
          });
        });
        return;
      }
      
      const file = files[currentIndex];
      const localPath = path.join(LOCAL_DIR, file);
      const remotePath = `${REMOTE_DIR}/${file.replace(/\\/g, '/')}`;
      const remoteDir = path.dirname(remotePath);
      
      // Create directory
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
        
        writeStream.on('error', (err) => {
          console.error(`Error ${file}:`, err.message);
          failed++;
          currentIndex++;
          uploadNext();
        });
        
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
