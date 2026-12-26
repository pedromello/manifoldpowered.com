import { Client } from "pg";
import { setTimeout as sleep } from "node:timers/promises";
import { prisma } from "infra/database";
import { prismaMigrationHost } from "infra/prisma-host";
import { marketingRequest, OutletMarketing } from "infra/outlet_marketing";
import { reconcile } from "models/outlet_delivery";

async function run() {
  const env = process.env;
  if (
    env.OUTLET_MARKETING_ENABLED !== "true" ||
    !env.OUTLET_RESEND_KEY ||
    env.VERCEL_ENV === "preview"
  )
    throw new Error("Marketing worker disabled");
  const marketing = new OutletMarketing(
    marketingRequest(env.OUTLET_RESEND_KEY),
    [env.OUTLET_SEGMENT_1 ?? "", env.OUTLET_SEGMENT_2 ?? ""],
    env.OUTLET_ALERT_FROM ?? "",
  );
  // Session advisory locks require a direct Postgres connection, never a transaction pool.
  const db = new Client({
    host: prismaMigrationHost(env.POSTGRES_HOST),
    port: Number(env.POSTGRES_PORT || 5432),
    user: env.POSTGRES_USER,
    password: env.POSTGRES_PASSWORD,
    database: env.POSTGRES_DB,
    ssl: env.NODE_ENV === "production",
  });
  await db.connect();
  try {
    const result = await db.query(
      "SELECT pg_try_advisory_lock(180018, 1) AS locked",
    );
    if (!result.rows[0].locked) throw new Error("Worker already active");
    const watch = process.argv.includes("--watch");
    do {
      try {
        await reconcile(marketing);
      } catch {
        console.error(
          "Outlet sync paused. Check the delivery queue and Resend before retrying.",
        );
        if (!watch) process.exitCode = 1;
      }
      if (watch) await sleep(60000);
    } while (watch);
  } finally {
    await db.end();
  }
}
run()
  .catch(() => {
    console.error(
      "Outlet worker unavailable. Check configuration and the worker lock.",
    );
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
