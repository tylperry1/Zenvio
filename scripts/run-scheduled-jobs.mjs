import { scheduledProbeStatus } from "./scheduled-probe-status.mjs";
// Only runs inside this repository's main-branch GitHub workflow. Never prints tokens or message bodies.
const audience = "https://gozenvio.com/api/jobs";
async function run() {
  if (
    process.env.GITHUB_REPOSITORY !== "tylperry1/Zenvio" ||
    process.env.GITHUB_REF !== "refs/heads/main"
  )
    throw Error("Trusted repository main branch required");
  const requestUrl = new URL(process.env.ACTIONS_ID_TOKEN_REQUEST_URL || "");
  if (
    requestUrl.protocol !== "https:" ||
    !requestUrl.hostname.endsWith(".actions.githubusercontent.com")
  )
    throw Error("Invalid identity endpoint");
  requestUrl.searchParams.set("audience", audience);
  const identity = await fetch(requestUrl, {
    headers: {
      Authorization: "Bearer " + process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN,
    },
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  if (!identity.ok) throw Error("Identity request failed");
  const token = (await identity.json()).value;
  if (typeof token !== "string") throw Error("Identity unavailable");
  const probe = process.env.SCHEDULED_JOB_MODE === "verify";
  const response = await fetch(audience + (probe ? "?probe=1" : ""), {
    headers: { Authorization: "Bearer " + token },
    redirect: "error",
    signal: AbortSignal.timeout(310000),
  });
  if (!response.ok)
    throw Error("Scheduled endpoint returned HTTP " + response.status);
  const result = await response.json();
  // Zenvio HQ: the same trusted workflow identity drains the durable agent
  // queue. Verification runs must stay read-only, and failures here never block
  // the delivery pipeline below. Only aggregate counts are logged.
  if (!probe)
  try {
    const hq = await fetch(audience + "?hq=1", {
      headers: { Authorization: "Bearer " + token },
      redirect: "error",
      signal: AbortSignal.timeout(240000),
    });
    if (hq.ok) {
      const hqResult = await hq.json();
      const counts = hqResult?.result || {};
      console.log(
        "HQ worker: " +
          JSON.stringify({
            ran: Number(counts.ran || 0),
            completed: Number(counts.completed || 0),
            waiting: Number(counts.waiting || 0),
            blocked: Number(counts.blocked || 0),
            skipped: counts.skipped || null,
          }),
      );
    } else {
      console.error("HQ worker returned HTTP " + hq.status + ". Queued work is preserved.");
    }
  } catch {
    console.error("HQ worker did not complete. Queued work is preserved for the next run.");
  }
  if (!result.configured)
    throw Error("Resend sender or integration configuration is missing");
  if (probe && result.emailDiagnostics) {
    const {
      senderDomain,
      credentialStatus,
      domainStatus,
      issue,
      failureCodes,
    } = result.emailDiagnostics;
    console.log(
      "Email configuration diagnostics: " +
        JSON.stringify({
          senderDomain,
          credentialStatus,
          domainStatus,
          issue,
          failureCodes,
        }),
    );
  }
  if (probe) {
    const status = scheduledProbeStatus(result);
    if (!status.ok) {
      console.error(status.message);
      throw Error("email_probe_failed");
    }
    console.log(status.message);
  } else
    console.log(
      result.busy
        ? "Another worker is processing the queue."
        : "Scheduled processing completed. Deliveries accepted: " +
            Number(result.sent || 0),
    );
}
run().catch(() => {
  console.error(
    "Scheduled processing failed. Check production scheduler health and delivery settings. No credentials or recipient data were logged.",
  );
  process.exitCode = 1;
});
