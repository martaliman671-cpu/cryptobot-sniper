const { Client } = require('ssh2');
const https = require('https');

const options = {
  hostname: '127.0.0.1',
  port: 3000,
  path: '/api/source-connections',
  method: 'GET',
  rejectUnauthorized: false
};

const req = https.request(options, (res) => {
  let data = '';
  res.on('data', (chunk) => { data += chunk; });
  res.on('end', () => { 
    console.log(data);
  });
});

req.on('error', (e) => {
  console.error('Error:', e.message);
  
  // Try HTTP instead
  const http = require('http');
  const httpReq = http.request({
    hostname: '127.0.0.1',
    port: 3000,
    path: '/api/source-connections',
    method: 'GET'
  }, (res) => {
    let data = '';
    res.on('data', (chunk) => { data += chunk; });
    res.on('end', () => { console.log(data); });
  });
  httpReq.on('error', (e2) => { console.error('Error:', e2.message); });
  httpReq.end();
});

req.end();