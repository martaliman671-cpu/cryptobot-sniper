const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Inserting user...');
  
  const sql = `INSERT INTO "User" (id, email, name, passwordHash, role, "createdAt", "updatedAt") 
VALUES ('user_admin', 'admin@example.com', 'Admin', '$2a$10$REPLACE_WITH_YOUR_HASH', 'SUPER_ADMIN', NOW(), NOW())
ON CONFLICT DO NOTHING;`;

  conn.exec(`PGPASSWORD=YOUR_DB_PASSWORD psql -h 127.0.0.1 -U parsercrypto_app -d parsercrypto_panel -c "${sql}"`, (err, stream) => {
    if (err) { console.error(err); conn.end(); return; }
    let o = '';
    stream.on('close', () => { 
      console.log(o || 'Done');
      console.log('Checking...');
      conn.exec('PGPASSWORD=YOUR_DB_PASSWORD psql -h 127.0.0.1 -U parsercrypto_app -d parsercrypto_panel -t -c "SELECT email FROM \\"User\\""', (e2, s2) => {
        let o2 = '';
        s2.on('close', () => { console.log(o2 || 'No user'); conn.end(); });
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