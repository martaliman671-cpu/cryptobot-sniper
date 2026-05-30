const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Checking users...');
  conn.exec('PGPASSWORD=YOUR_DB_PASSWORD psql -h 127.0.0.1 -U parsercrypto_app -d parsercrypto_panel -c "SELECT id, email, passwordHash IS NOT NULL as has_pwd FROM \\"User\\""', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log(o);
      console.log('\n--- Check web errors ---');
      conn.exec('tail -20 /root/.pm2/logs/parsercrypto-web-error.log', (e2, s2) => {
        s2.on('close', () => conn.end());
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