const { Client } = require('ssh2');
const fs = require('fs');
const path = require('path');

const conn = new Client();

const VPS_HOST = 'YOUR_SERVER_IP';
const VPS_USER = 'root';
const VPS_PASS = 'YOUR_SSH_PASSWORD';
const LOCAL_DIR = 'O:\\Projects\\cursor project\\РїР°СЂСЃРµСЂ РєР±';
const REMOTE_DIR = '/opt/parsercrypto-panel/app';

const EXCLUDE = ['node_modules', '.next', '.git', '*-old.ts', 'deploy-vps.js', 'test-ssh.ps1', 'test-git-ssh.ps1', 'deploy-vps.js', 'test-ssh.ps1', 'scripts'];

function getFiles(dir, base = '') {
  const files = [];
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
  return files;
}

console.log('Scanning files...');
const files = getFiles(LOCAL_DIR);
console.log(`Found ${files.length} files to upload`);

conn.on('ready', () => {
  console.log('Connected! Uploading files...');
  
  let uploaded = 0;
  let failed = 0;
  
  const uploadNext = (index) => {
    if (index >= files.length) {
      console.log(`\nUploaded ${uploaded} files, ${failed} failed`);
      console.log('Running build...');
      
      conn.exec(`cd ${REMOTE_DIR} && npm run build 2>&1`, (err, stream) => {
        if (err) {
          console.error('Build error:', err);
          conn.end();
          return;
        }
        
        let output = '';
        stream.on('close', (code) => {
          console.log('Build output:', output);
          console.log('Build code:', code);
          
          console.log('Restarting pm2...');
          conn.exec(`cd ${REMOTE_DIR} && pm2 restart all 2>&1`, (err2, stream2) => {
            if (err2) {
              console.error('Restart error:', err2);
              conn.end();
              return;
            }
            
            let output2 = '';
            stream2.on('close', () => {
              console.log('Restart output:', output2);
              console.log('Done!');
              conn.end();
            });
            
            stream2.on('data', (data) => {
              output2 += data.toString();
              process.stdout.write(data);
            });
            
            stream2.stderr.on('data', (data) => {
              process.stderr.write(data);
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
    
    const file = files[index];
    const localPath = path.join(LOCAL_DIR, file);
    const remotePath = `${REMOTE_DIR}/${file.replace(/\\/g, '/')}`;
    const remoteDir = path.dirname(remotePath);
    
    conn.sftp((err, sftp) => {
      if (err) {
        console.error(`SFTP error for ${file}:`, err);
        failed++;
        uploadNext(index + 1);
        return;
      }
      
      // Create directory first
      conn.exec(`mkdir -p ${remoteDir}`, (err) => {
        const readStream = fs.createReadStream(localPath);
        const writeStream = sftp.createWriteStream(remotePath);
        
        writeStream.on('close', () => {
          uploaded++;
          if (uploaded % 10 === 0 || index === files.length - 1) {
            console.log(`Progress: ${uploaded}/${files.length}`);
          }
          uploadNext(index + 1);
        });
        
        writeStream.on('error', (err) => {
          console.error(`Write error for ${file}:`, err);
          failed++;
          uploadNext(index + 1);
        });
        
        readStream.pipe(writeStream);
      });
    });
  };
  
  uploadNext(0);
  
}).on('error', (err) => {
  console.error('Connection error:', err);
}).connect({
  host: VPS_HOST,
  port: 22,
  username: VPS_USER,
  password: VPS_PASS,
  readyTimeout: 30000
});
