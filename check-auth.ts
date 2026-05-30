import { decryptToken } from "./src/lib/crypto";
import { prisma } from "./src/lib/db";

async function main() {
  const sources = await prisma.sourceConnection.findMany({
    where: { id: { in: ['cmngeqx5m0007bqvaworop2hz', 'cmnfsodae0009hg4jdcxmftrj'] } },
    select: { id: true, title: true, accessTokenEnc: true, browserDebugUrl: true }
  });

  for (const src of sources) {
    console.log('=== Source:', src.id, src.title, '===');
    let token = '';
    try {
      token = await decryptToken(src.accessTokenEnc);
    } catch (e) {
      console.log('Decrypt error:', (e as Error).message);
      continue;
    }

    const { chromium } = await import('playwright');
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext();
    await context.addCookies([{
      name: 'access_token',
      value: token,
      url: 'https://app.send.tg',
      httpOnly: false,
      secure: true,
      sameSite: 'Lax'
    }]);

    const page = await context.newPage();
    await page.goto('https://app.send.tg/p2c/orders', { waitUntil: 'networkidle', timeout: 15000 });
    await page.waitForTimeout(5000);

    const fullContent = await page.evaluate(() => document.body.innerText);
    console.log('Full page content length:', fullContent.length);
    console.log('Full page content:', fullContent.substring(0, 3000));

    // Check for buttons
    const buttons = await page.evaluate(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      return btns.map(b => ({ text: b.textContent?.trim(), visible: b.offsetParent !== null }));
    });
    console.log('Buttons count:', buttons.length);
    console.log('Buttons:', JSON.stringify(buttons.slice(0, 10), null, 2));

    // Check for spans with "оплатить"
    const paySpans = await page.evaluate(() => {
      const spans = Array.from(document.querySelectorAll('span'));
      return spans.filter(s => /оплатить/i.test(s.textContent || '')).map(s => ({ text: s.textContent?.trim() }));
    });
    console.log('Pay spans:', JSON.stringify(paySpans, null, 2));

    // Check for list items
    const listItems = await page.evaluate(() => {
      const items = Array.from(document.querySelectorAll('[role="listitem"]'));
      return items.map(i => ({ text: i.textContent?.trim().substring(0, 100) }));
    });
    console.log('List items:', listItems.length);
    console.log('List items:', JSON.stringify(listItems.slice(0, 5), null, 2));

    await page.screenshot({ path: `/tmp/screenshot-${src.id}.png`, fullPage: true });
    console.log('Screenshot saved');

    await browser.close();
    console.log('');
  }

  await prisma.$disconnect();
}

main().catch(e => { console.error(e); process.exit(1); });
