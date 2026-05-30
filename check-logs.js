const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Checking worker logs...');
  conn.exec('pm2 logs parsercrypto-worker --lines 30 --nostream 2>&1', (err, stream) => {
    if (err) {
      console.error('Error:', err);
      conn.end();
      return;
    }
    
    let output = '';
    stream.on('close', () => {
      console.log(output);
      conn.end();
    });
    
    stream.on('data', (data) => {
      output += data.toString();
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
