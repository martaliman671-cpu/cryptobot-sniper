import { PrismaClient } from "@prisma/client";

const databaseUrl =
  process.env.DATABASE_URL ||
  "postgresql://parsercrypto_app:YOUR_DB_PASSWORD@127.0.0.1:5433/parsercrypto_panel?schema=public&connection_limit=1&pool_timeout=30";

const sourceId = process.env.PROD_CAPTURE_SOURCE_ID?.trim() || "";
const sourceTitle = process.env.PROD_CAPTURE_SOURCE_TITLE?.trim() || "";
const browserDebugUrl = process.env.LIVE_BROWSER_CDP_URL?.trim() || "http://127.0.0.1:9222";
const captureNodeId = process.env.CAPTURE_NODE_ID?.trim() || "gang-pc";

if (!sourceId && !sourceTitle) {
  throw new Error("Set PROD_CAPTURE_SOURCE_ID or PROD_CAPTURE_SOURCE_TITLE");
}

const prisma = new PrismaClient({
  datasources: {
    db: {
      url: databaseUrl,
    },
  },
});

async function main() {
  const where = sourceId
    ? { id: sourceId }
    : { title: sourceTitle };

  const updated = await prisma.sourceConnection.updateMany({
    where,
    data: {
      runtimeMode: "LIVE_BROWSER_TOKEN",
      browserDebugUrl,
      captureNodeId,
      status: "CONNECTED",
      isActive: true,
    },
  });

  if (updated.count === 0) {
    throw new Error("No source connection matched the provided id/title");
  }

  const rows = await prisma.sourceConnection.findMany({
    where,
    select: {
      id: true,
      title: true,
      runtimeMode: true,
      status: true,
      isActive: true,
      browserDebugUrl: true,
      captureNodeId: true,
      updatedAt: true,
    },
  });

  console.log(JSON.stringify({ updatedCount: updated.count, rows }, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
