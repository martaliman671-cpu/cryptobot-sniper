const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Checking PM2 status...');
  conn.exec('pm2 jlist 2>&1 | head -50', (err, stream) => {
    if (err) {
      console.error('Error:', err);
      conn.end();
      return;
    }
    
    stream.on('close', () => {
      conn.end();
    });
    
    stream.on('data', (data) => {
      process.stdout.write(data);
    });
  });
}).on('error', (err) => {
  console.error('Connection error:', err);
}).connect({
  host: 'YOUR_SERVER_IP',
  port: 22,
  username: 'root',
  password: 'YOUR_SSH_PASSWORD',
  readyTimeout: 30000
});
