const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Fixing nginx config to use port 3000...');
  conn.exec('sed -i "s/proxy_pass http://127.0.0.1:3015/proxy_pass http://127.0.0.1:3000/" /etc/nginx/sites-available/YOUR_DOMAIN && nginx -t && systemctl reload nginx', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log(o || 'Fixed!');
      console.log('Testing...');
      setTimeout(() => {
        conn.exec('curl -s -o /dev/null -w "%{http_code}" https://YOUR_DOMAIN', (e2, s2) => {
          let o2 = '';
          s2.on('close', () => { 
            console.log('HTTP:', o2);
            if (o2 === '200') {
              console.log('SUCCESS! https://YOUR_DOMAIN works!');
            }
            conn.end();
          });
          s2.on('data', d => process.stdout.write(d));
        });
      }, 2000);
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