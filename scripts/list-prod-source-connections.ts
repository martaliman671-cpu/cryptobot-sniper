import { PrismaClient } from "@prisma/client";

const databaseUrl =
  process.env.DATABASE_URL ||
  "postgresql://parsercrypto_app:YOUR_DB_PASSWORD@127.0.0.1:5433/parsercrypto_panel?schema=public&connection_limit=1&pool_timeout=30";

const prisma = new PrismaClient({
  datasources: {
    db: {
      url: databaseUrl,
    },
  },
});

async function main() {
  const connections = await prisma.sourceConnection.findMany({
    select: {
      id: true,
      title: true,
      workspaceId: true,
      ownerUserId: true,
      runtimeMode: true,
      status: true,
      browserDebugUrl: true,
      captureNodeId: true,
      createdAt: true,
      updatedAt: true,
    },
    orderBy: [{ updatedAt: "desc" }, { createdAt: "desc" }],
    take: 50,
  });

  console.log(JSON.stringify(connections, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
