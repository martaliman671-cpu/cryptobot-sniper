import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  await prisma.$executeRawUnsafe(`ALTER TABLE "SourceConnection" ADD COLUMN IF NOT EXISTS "browserDebugUrl" TEXT`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "SourceConnection" ADD COLUMN IF NOT EXISTS "captureNodeId" TEXT`);
  console.log("Migration done");
  await prisma.$disconnect();
}

main().catch(e => { console.error(e); process.exit(1); });
