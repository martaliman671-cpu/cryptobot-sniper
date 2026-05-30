const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Checking worker status and recent logs...');
  conn.exec('pm2 jlist | jq ".[] | select(.name=="parsercrypto-worker") | {status:.pm2_env.status,uptime:.pm2_env.pm_uptime,restarts:.restart_time}" 2>&1', (err, stream) => {
    if (err) { 
      conn.exec('pm2 jlist 2>&1', (e2, s2) => {
        let o = '';
        s2.on('close', () => { console.log(o); conn.end(); });
        s2.on('data', d => process.stdout.write(d));
      });
      return;
    }
    let o = '';
    stream.on('close', () => { console.log(o); conn.end(); });
    stream.on('data', d => process.stdout.write(d));
  });
}).on('error', e => console.error(e)).connect({
  host: 'YOUR_SERVER_IP',
  port: 22,
  username: 'root',
  password: 'YOUR_SSH_PASSWORD',
  readyTimeout: 30000
});