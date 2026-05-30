const { Client } = require('ssh2');
const fs = require('fs');
const path = require('path');

const conn = new Client();

const VPS_HOST = 'YOUR_SERVER_IP';
const VPS_USER = 'root';
const VPS_PASS = 'YOUR_SSH_PASSWORD';

console.log('Connecting to VPS...');

conn.on('ready', () => {
  console.log('Connected! Running commands...');
  
  const commands = [
    'cd /root/order-panel-mvp && git pull 2>&1 || echo "No git repo, need to upload"',
    'pm2 stop all 2>&1 || echo "No pm2"',
    'npm run build 2>&1',
    'pm2 restart all 2>&1 || echo "No pm2"',
    'pm2 logs --lines 20 --nostream 2>&1'
  ];
  
  const execCommands = commands.join(' && ');
  
  conn.exec(execCommands, (err, stream) => {
    if (err) {
      console.error('Exec error:', err);
      conn.end();
      return;
    }
    
    let output = '';
    stream.on('close', (code) => {
      console.log('Output:', output);
      console.log('Done, code:', code);
      conn.end();
    });
    
    stream.on('data', (data) => {
      output += data.toString();
      process.stdout.write(data);
    });
    
    stream.stderr.on('data', (data) => {
      process.stderr.write(data);
    });
  });
}).on('error', (err) => {
  console.error('Connection error:', err);
}).connect({
  host: VPS_HOST,
  port: 22,
  username: VPS_USER,
  password: VPS_PASS,
  readyTimeout: 20000
});
