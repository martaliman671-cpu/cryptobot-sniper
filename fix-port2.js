const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Changing port 3015 to 3000...');
  conn.exec('cd /etc/nginx/sites-available && cp YOUR_DOMAIN YOUR_DOMAIN.bak && sed "s/3015/3000/g" YOUR_DOMAIN.bak > YOUR_DOMAIN && nginx -t', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log(o);
      console.log('\nReloading nginx...');
      conn.exec('nginx -s reload', (e2, s2) => {
        s2.on('close', () => {
          setTimeout(() => {
            conn.exec('curl -s -o /dev/null -w "%{http_code}" https://YOUR_DOMAIN', (e3, s3) => {
              s3.on('close', () => conn.end());
              s3.on('data', d => console.log(d.toString()));
            });
          }, 2000);
        });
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