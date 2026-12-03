import { NextRequest } from "next/server";
import { getPool } from "@/lib/db";
import { body, failure, sameOrigin, session, string, ApiError } from "@/lib/server";
import { normalizeE164 } from "@/lib/twilio";
export const dynamic = "force-dynamic";
export async function GET(request: NextRequest) { try {
    const { token } = await session();
    const requested = request.nextUrl.searchParams.get("phone");
    const phone = requested ? normalizeE164(requested) : null;
    const { rows } = await getPool().query("select id,phone_e164,scope,status,source,country_code,recorded_at,revoked_at from private.contact_consents where user_id=$1 and ($2::text is null or phone_e164=$2) order by recorded_at desc limit 100", [token, phone]);
    return Response.json({ consents: rows }, { headers: { "Cache-Control": "no-store" } });
}
catch (e) {
    return failure(e);
} }
export async function POST(request: NextRequest) { try {
    sameOrigin(request);
    const { token } = await session(), input = await body(request), phone = normalizeE164(string(input.phone, "phone", 20)), evidence = string(input.evidence, "consent evidence", 1000, 8);
    if (!["appointment", "transactional", "marketing"].includes(String(input.scope)) || !["opted_in", "opted_out"].includes(String(input.status)) || !["written", "verbal"].includes(String(input.source)))
        throw new ApiError("Invalid consent record.");
    const country = string(input.countryCode, "country", 2, 2).toUpperCase();
    if (!/^[A-Z]{2}$/.test(country))
        throw new ApiError("Invalid country.");
    await getPool().query(`insert into private.contact_consents(user_id,phone_e164,scope,status,source,country_code,evidence,revoked_at) values($1,$2,$3,$4,$5,$6,$7,case when $4='opted_out' then now() else null end) on conflict(user_id,phone_e164,scope) do update set status=$4,source=$5,evidence=$7,recorded_at=now(),revoked_at=case when $4='opted_out' then now() else null end`, [token, phone, input.scope, input.status, input.source, country, JSON.stringify({ recordedBy: token, statement: evidence })]);
    return Response.json({ ok: true });
}
catch (e) {
    return failure(e);
} }
