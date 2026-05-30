const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Listing all source connections...');
  conn.exec('PGPASSWORD=YOUR_DB_PASSWORD psql -h 127.0.0.1 -U parsercrypto_app -d parsercrypto_panel -t -c "SELECT id, title, \\"isActive\\" FROM \\"SourceConnection\\" ORDER BY \\"createdAt\\" DESC LIMIT 10;"', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log(o || 'Empty');
      console.log('\n--- Now disabling ID cmnt0xzf40001h0ibejs8a0hp via SQL ---');
      conn.exec('PGPASSWORD=YOUR_DB_PASSWORD psql -h 127.0.0.1 -U parsercrypto_app -d parsercrypto_panel -c "UPDATE \\"SourceConnection\\" SET \\"isActive\\" = false WHERE id = \\'cmnt0xzf40001h0ibejs8a0hp\\';"', (e2, s2) => {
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