import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();
async function main() {
  const orders = await prisma.caughtOrder.findMany({
    where: {
      OR: [
        { createdAt: { gte: new Date('2026-04-03T11:30:00Z'), lte: new Date('2026-04-03T12:00:00Z') } },
        { updatedAt: { gte: new Date('2026-04-03T11:30:00Z'), lte: new Date('2026-04-03T12:00:00Z') } },
      ]
    },
    include: { incomingOrder: true },
    orderBy: { createdAt: 'desc' }
  });
  console.log(JSON.stringify(orders, null, 2));
  await prisma.$disconnect();
}
main().catch(e => { console.error(e); process.exit(1); });
