import { createHash } from "node:crypto";
import { getPool } from "../db";

/**
 * Server-side throttle for CEO mutations. It protects the HQ command surface
 * from a runaway client loop; reads (polling) are not counted.
 */
export async function allowHqRequest(
  actor: string,
  action: string,
  limit = 30,
): Promise<boolean> {
  // Never store the CEO's address in the limiter table.
  const key = createHash("sha256").update(`${actor}:${action}`).digest("hex");
  const { rows } = await getPool().query<{ count: number }>(
    `insert into hq.request_limits as limits(key,count,window_start) values($1,1,now())
     on conflict(key) do update set
       count = case when limits.window_start < now() - interval '1 minute'
                    then 1 else limits.count + 1 end,
       window_start = case when limits.window_start < now() - interval '1 minute'
                           then now() else limits.window_start end
     returning count`,
    [key],
  );
  return Number(rows[0]?.count || 0) <= limit;
}
