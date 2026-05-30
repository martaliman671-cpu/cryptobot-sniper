const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Listing connections...');
  conn.exec('PGPASSWORD=YOUR_DB_PASSWORD psql -h 127.0.0.1 -U parsercrypto_app -d parsercrypto_panel -c "SELECT id, title, isActive FROM SourceConnection ORDER BY createdAt DESC LIMIT 10;"', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log(o);
      conn.end();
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