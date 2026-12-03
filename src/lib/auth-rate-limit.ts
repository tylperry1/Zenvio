import { createHash } from "node:crypto";
import { getPool } from "./db";

// Better Auth has its own HTTP rate limit; this shared counter covers the API
// facade too. The key includes the client IP so one caller cannot consume a
// victim's email budget (login lockout), while a per-source ceiling still stops
// one host from enumerating many addresses. Neither key stores the raw email.
const PAIR_LIMIT = 10;
const SOURCE_LIMIT = 30;

export async function allowAuthAttempt(action: string, address: string, ip = "unknown") {
    const normalized = address.toLowerCase();
    const pair = createHash("sha256").update(`pair:${action}:${normalized}:${ip}`).digest("hex");
    const source = createHash("sha256").update(`source:${action}:${ip}`).digest("hex");
    const { rows } = await getPool().query(
        `insert into private.auth_attempts(key,count,window_start) values($1,1,now()),($2,1,now())
         on conflict(key) do update set
           count=case when auth_attempts.window_start<now()-interval '1 minute' then 1 else auth_attempts.count+1 end,
           window_start=case when auth_attempts.window_start<now()-interval '1 minute' then now() else auth_attempts.window_start end
         returning key,count`,
        [pair, source],
    );
    const count = (key: string) => {
        const row = rows.find((r: { key: string }) => r.key === key) as { count: number | string } | undefined;
        return Number(row?.count ?? 0);
    };
    return count(pair) <= PAIR_LIMIT && count(source) <= SOURCE_LIMIT;
}
