const fs = require('fs');
const path = require('path');

const appDir = path.join('O:', 'Projects', 'cursor project', 'парсер кб', 'src', 'app');

console.log('Files in src/app:');
const entries = fs.readdirSync(appDir, { withFileTypes: true });
for (const e of entries) {
  console.log(e.isDirectory() ? e.name + '/' : e.name);
}