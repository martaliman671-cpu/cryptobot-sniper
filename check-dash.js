const fs = require('fs');
const path = require('path');

const dashDir = path.join('O:', 'Projects', 'cursor project', 'парсер кб', 'src', 'app', '(dashboard)');

console.log('Files in (dashboard):');
const entries = fs.readdirSync(dashDir, { withFileTypes: true });
for (const e of entries) {
  console.log(e.isDirectory() ? e.name + '/' : e.name);
}