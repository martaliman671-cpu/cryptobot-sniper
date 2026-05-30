const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Restarting nginx completely...');
  conn.exec('nginx -s stop && sleep 1 && nginx', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log(o || 'Restarted');
      console.log('Testing after full restart...');
      setTimeout(() => {
        conn.exec('curl -s -o /dev/null -w "%{http_code}" https://YOUR_DOMAIN', (e2, s2) => {
          let o2 = '';
          s2.on('close', () => { 
            console.log('HTTP:', o2);
            if (o2 === '200') {
              console.log('SUCCESS! https://YOUR_DOMAIN works!');
            } else {
              console.log('Still not working - checking config...');
              conn.exec('grep proxy_pass /etc/nginx/sites-available/YOUR_DOMAIN', (e3, s3) => {
                s3.on('close', () => conn.end());
                s3.on('data', d => console.log(d.toString()));
              });
            }
          });
          s2.on('data', d => process.stdout.write(d));
        });
      }, 3000);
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