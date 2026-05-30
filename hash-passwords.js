const { hash } = require('bcryptjs');

async function main() {
  const passwords = ['AFSFAS2123das12', 'gagaga1A'];
  for (const pwd of passwords) {
    const h = await hash(pwd, 10);
    console.log(`${pwd}: ${h}`);
  }
}

main();