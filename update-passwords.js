const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Updating passwords...');
  
  const hash1 = '$2a$10$REPLACE_WITH_YOUR_HASH';
  const hash2 = '$2a$10$REPLACE_WITH_YOUR_HASH';
  
  // Update DAMIR
  conn.exec(`PGPASSWORD=YOUR_DB_PASSWORD psql -h 127.0.0.1 -U parsercrypto_app -d parsercrypto_panel -c "UPDATE \\"User\\" SET passwordHash='${hash1}' WHERE email='admin@example.com'"`, (err, s1) => {
    s1.on('close', () => {
      // Update mvop
      conn.exec(`PGPASSWORD=YOUR_DB_PASSWORD psql -h 127.0.0.1 -U parsercrypto_app -d parsercrypto_panel -c "UPDATE \\"User\\" SET passwordHash='${hash2}' WHERE email='admin@example.com'"`, (err2, s2) => {
        s2.on('close', () => {
          // Update zaaah
          conn.exec(`PGPASSWORD=YOUR_DB_PASSWORD psql -h 127.0.0.1 -U parsercrypto_app -d parsercrypto_panel -c "UPDATE \\"User\\" SET passwordHash='${hash2}' WHERE email='admin@example.com'"`, (err3, s3) => {
            s3.on('close', () => {
              console.log('All updated!');
              conn.end();
            });
            s3.on('data', d => process.stdout.write(d));
          });
        });
        s2.on('data', d => process.stdout.write(d));
      });
    });
    s1.on('data', d => process.stdout.write(d));
  });
}).on('error', e => console.error(e)).connect({
  host: 'YOUR_SERVER_IP',
  port: 22,
  username: 'root',
  password: 'YOUR_SSH_PASSWORD',
  readyTimeout: 30000
});