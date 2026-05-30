const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Updating nginx to port 3002...');
  conn.exec('sed -i "s/3000/3002/g" /etc/nginx/sites-available/YOUR_DOMAIN && nginx -s reload', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log(o || 'Done');
      console.log('Testing external...');
      conn.exec('curl -sL -o /dev/null -w "%{http_code}" https://YOUR_DOMAIN', (e2, s2) => {
        let o2 = '';
        s2.on('close', () => { 
          console.log('External HTTP:', o2);
          conn.end();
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