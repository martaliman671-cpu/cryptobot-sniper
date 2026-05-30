const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Checking users in database...');
  conn.exec('PGPASSWORD=YOUR_DB_PASSWORD psql -h 127.0.0.1 -U parsercrypto_app -d parsercrypto_panel -t -c "SELECT id, email, name FROM User LIMIT 5;"', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log(o || 'No users');
      console.log('\n--- Check if password hash changed ---');
      conn.exec('grep NEXTAUTH_SECRET /opt/parsercrypto-panel/app/.env', (e2, s2) => {
        let o2 = '';
        s2.on('close', () => { console.log(o2); conn.end(); });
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