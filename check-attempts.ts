import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();
async function main() {
  const attempts = await prisma.processingAttempt.findMany({
    where: {
      OR: [
        { caughtOrderId: 'cmniu2wrl003l10systpgiegd' },
        { incomingOrderId: 'cmniu2won003j10syl3wh9ida' },
      ]
    },
    orderBy: { createdAt: 'asc' }
  });
  console.log(JSON.stringify(attempts, null, 2));
  await prisma.$disconnect();
}
main().catch(e => { console.error(e); process.exit(1); });
