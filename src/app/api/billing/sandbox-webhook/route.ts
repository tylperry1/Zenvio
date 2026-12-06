import Stripe from "stripe";
import { NextRequest } from "next/server";
import { integrationValue } from "@/lib/platform-settings";
import { getPool } from "@/lib/db";
import { processStripeEvent, type StripeWebhookDeps } from "@/lib/stripe-webhook";
import { saveSubscription } from "@/lib/subscription-management";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest) {
  const key = await integrationValue("STRIPE_SANDBOX_SECRET_KEY");
  const secret = await integrationValue("STRIPE_SANDBOX_WEBHOOK_SECRET");
  if (!/^(sk|rk)_test_/.test(key) || !secret)
    return Response.json({ error: "Sandbox webhook unavailable." }, { status: 503 });
  if (Number(req.headers.get("content-length")) > 1000000)
    return new Response(null, { status: 413 });
  const raw = await req.text();
  if (raw.length > 1000000) return new Response(null, { status: 413 });

  let event: Stripe.Event;
  try {
    event = new Stripe(key).webhooks.constructEvent(
      raw,
      req.headers.get("stripe-signature") || "",
      secret,
    );
  } catch {
    return Response.json({ error: "Invalid signature." }, { status: 400 });
  }
  if (event.livemode)
    return Response.json({ error: "Live events are not accepted." }, { status: 400 });

  const object = event.data.object as {
    metadata?: { zenvio_sandbox_run?: string; zenvio_lifecycle_run?: string; user_id?: string };
  };
  const db = getPool();
  const sandboxRun = object.metadata?.zenvio_sandbox_run;
  const lifecycleRun = object.metadata?.zenvio_lifecycle_run;
  const fixtureUser = object.metadata?.user_id;

  if (sandboxRun && UUID.test(sandboxRun)) {
    await db.query(
      "INSERT INTO private.stripe_sandbox_events(id,run_id,kind) SELECT $1,id,$3 FROM private.stripe_sandbox_runs WHERE id=$2 ON CONFLICT DO NOTHING",
      [event.id, sandboxRun, event.type],
    );
  }

  if (lifecycleRun && UUID.test(lifecycleRun) && fixtureUser && UUID.test(fixtureUser)) {
    const state = await db.query(
      "SELECT 1 FROM private.stripe_sandbox_runs WHERE id=$1 AND created_at>now()-interval '4 hours'",
      [lifecycleRun],
    );
    if (state.rowCount) {
      try {
        const deps: StripeWebhookDeps = {
          connect: () => getPool().connect(),
          stripe: new Stripe(key),
          saveSubscription,
          // The lifecycle acceptance covers subscription synchronization. Add-on
          // settlement remains covered by its own signed acceptance tests.
          settleAddon: async () => false,
          refundAddon: async () => false,
        };
        const result = await processStripeEvent(event, deps);
        return Response.json({
          received: true,
          duplicate: result.duplicate,
          outcome: result.outcome,
        });
      } catch {
        return Response.json({ error: "Lifecycle event processing failed." }, { status: 500 });
      }
    }
  }

  return Response.json({ received: true });
}
