const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Finding source connection with title "123"...');
  
  conn.exec('cd /opt/parsercrypto-panel/app && npx prisma sourceConnection-findMany --where title=123 --json 2>&1', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log(o);
      // Try direct query
      console.log('\n--- Trying direct SQL ---');
      conn.exec('cd /opt/parsercrypto-panel/app && PGPASSWORD=YOUR_DB_PASSWORD psql -h 127.0.0.1 -U parsercrypto_app -d parsercrypto_panel -c "SELECT id, title, isActive FROM \\"SourceConnection\\" WHERE title ILIKE \\"%123%\\";"', (e2, s2) => {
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