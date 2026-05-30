const { Client } = require('ssh2');

const conn = new Client();

conn.on('ready', () => {
  console.log('Testing site...');
  conn.exec('curl -sL -o /dev/null -w "%{http_code}" https://YOUR_DOMAIN', (err, stream) => {
    let o = '';
    stream.on('close', () => { 
      console.log('HTTP:', o);
      if (o === '200') {
        console.log('SUCCESS! Site works!');
      }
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