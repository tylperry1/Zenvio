import { Pool } from "pg";
import { postgresConnectionString } from "../src/lib/postgres-connection.mjs";

// Applies the analytics retention policy (default 90 days, configurable in
// private.analytics_settings). Safe to run repeatedly; never touches business
// data outside the analytics tables.
if (!process.env.DATABASE_URL) {
  console.log("Database not configured; analytics retention skipped.");
  process.exit(0);
}
const pool = new Pool({
  connectionString: postgresConnectionString(process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL),
  max: 1,
  connectionTimeoutMillis: 15000,
});
try {
  await pool.query("select private.purge_analytics()");
  const { rows } = await pool.query("select retention_days from private.analytics_settings where id");
  console.log(`Analytics retention applied (${rows[0]?.retention_days ?? 90} days).`);
} finally {
  await pool.end();
}
