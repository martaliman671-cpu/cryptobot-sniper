const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
async function main() {
  const orders = await prisma.incomingOrder.findMany({
    where: { createdAt: { gte: new Date('2026-04-03T11:45:00.000Z') } },
    orderBy: { createdAt: 'desc' },
    take: 10
  });
  console.log(JSON.stringify(orders, null, 2));
  await prisma.disconnect();
}
main().catch(e => { console.error(e); process.exit(1); });
