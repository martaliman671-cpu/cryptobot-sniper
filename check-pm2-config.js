const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Checking ecosystem config and checking PM2...');
  
  conn.exec('ls -la /opt/parsercrypto-panel/app/ecosystem.config.cjs', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log(o);
      console.log('\nChecking pm2 list:');
      conn.exec('pm2 jlist', (e2, s2) => {
        let o2 = '';
        s2.on('close', () => { 
          console.log(o2.substring(0, 500));
          conn.end(); 
        });
        s2.on('data', d => process.stdout.write(d));
      });
    });
    stream.on('data', d => process.stdout.write(d));
  });
}).on('error', e => console.error(e)).connect({
  host: 'YOUR_SERVER_IP',
  port: 22,
  username: 'root',
  password: 'YOUR_SSH_PASSWORD',
  readyTimeout: 30000
});