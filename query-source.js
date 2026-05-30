const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Querying source connections...');
  conn.exec('PGPASSWORD=YOUR_DB_PASSWORD psql -h 127.0.0.1 -U parsercrypto_app -d parsercrypto_panel -t -c "SELECT id, title, \"isActive\" FROM \\"SourceConnection\\" WHERE title LIKE \\"%123%\\" OR title ILIKE \\"%test%\\";"', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log(o);
      console.log('\n--- Now disabling via API ---');
      // Find all source IDs with 123
      conn.exec('curl -s http://localhost:3000/api/source-connections 2>&1 | head -50', (e2, s2) => {
        let o2 = '';
        s2.on('close', () => { console.log(o2 || 'No response'); conn.end(); });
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