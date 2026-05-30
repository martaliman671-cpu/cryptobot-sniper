const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Creating user via simple query...');
  conn.exec('PGPASSWORD=YOUR_DB_PASSWORD psql -h 127.0.0.1 -U parsercrypto_app -d parsercrypto_panel -c "SELECT 1"', (err, stream) => {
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