const { exec } = require('child_process');

exec('git status --short', { cwd: 'O:\\Projects\\cursor project\\парсер кб' }, (e, o) => {
  console.log(o || 'No changes');
});