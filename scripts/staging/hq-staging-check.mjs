/**
 * Staging end-to-end check for the HQ conversation flow.
 * Runs against the app on BASE with a real master-admin session.
 * Secrets come from the inherited environment; none are printed or stored.
 */
const BASE = process.env.BASE || "http://127.0.0.1:3003";
const OWNER_EMAIL = process.env.MASTER_ADMIN_EMAIL;
const OWNER_PASSWORD = process.env.OWNER_PASSWORD;
const SETUP_TOKEN = process.env.MASTER_ADMIN_SETUP_TOKEN;

let cookie = "";
const results = [];
function record(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

async function call(path, options = {}) {
  const headers = {
    Origin: BASE,
    "Content-Type": "application/json",
    ...(cookie ? { Cookie: cookie } : {}),
    ...(options.headers || {}),
  };
  const response = await fetch(`${BASE}${path}`, {
    ...options,
    headers,
    redirect: "manual",
  });
  const setCookie = response.headers.getSetCookie?.() || [];
  if (setCookie.length) {
    cookie = setCookie
      .map((entry) => entry.split(";")[0])
      .filter((entry) => !entry.endsWith("="))
      .join("; ");
  }
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  return { status: response.status, data, text };
}

const requestId = (label) =>
  `stg-${label}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

async function ask(department, body) {
  return call("/api/hq", {
    method: "POST",
    body: JSON.stringify({
      action: "ask-director",
      department,
      body,
      requestId: requestId(department),
    }),
  });
}

async function main() {
  // 1. Owner bootstrap ------------------------------------------------------
  const setup = await call("/api/owner/setup", {
    method: "POST",
    body: JSON.stringify({
      token: SETUP_TOKEN,
      name: "Staging Owner",
      password: OWNER_PASSWORD,
    }),
  });
  const alreadySetUp =
    setup.status === 409 || /setup is complete/i.test(setup.text || "");
  record(
    "master admin provisioned",
    setup.status === 200 || alreadySetUp,
    `HTTP ${setup.status}${alreadySetUp ? " (already provisioned)" : ""}`,
  );

  // 2. Sign in --------------------------------------------------------------
  const signIn = await call("/api/auth/sign-in/email", {
    method: "POST",
    body: JSON.stringify({ email: OWNER_EMAIL, password: OWNER_PASSWORD }),
  });
  record("master admin signed in", signIn.status === 200, `HTTP ${signIn.status}`);

  const gate = await call("/api/hq?view=departments", { method: "GET" });
  record(
    "HQ accepts the session",
    gate.status === 200 && Array.isArray(gate.data?.agents),
    `HTTP ${gate.status}, agents=${gate.data?.agents?.length ?? "n/a"}`,
  );

  // 3. Two directors --------------------------------------------------------
  const marketing = await ask(
    "marketing",
    "Give me your three marketing priorities for this week and one campaign idea. Keep it short.",
  );
  const finance = await ask(
    "finance",
    "Summarise what you can see about revenue and expenses. If a figure is not connected, say so. Keep it short.",
  );
  for (const [label, response] of [
    ["marketing", marketing],
    ["finance", finance],
  ]) {
    const result = response.data?.result;
    record(
      `${label} request accepted`,
      response.status === 200 && Boolean(result),
      `HTTP ${response.status}, status=${result?.status ?? "n/a"}${
        result?.note ? `, note=${result.note.slice(0, 120)}` : ""
      }`,
    );
    record(
      `${label} director replied with text`,
      Boolean(result?.reply?.body && result.reply.body.length > 40),
      result?.reply?.body
        ? `${result.reply.body.length} chars`
        : result?.note || "no reply body",
    );
  }

  // 4. CEO command bar ------------------------------------------------------
  const briefing = await call("/api/hq", {
    method: "POST",
    body: JSON.stringify({
      action: "command",
      text: "CEO, give me a company-wide status report.",
      awaitResult: true,
    }),
  });
  record(
    "CEO company-wide summary",
    briefing.status === 200 &&
      briefing.data?.result?.kind === "briefing" &&
      (briefing.data?.result?.text || "").includes("Company status"),
    `HTTP ${briefing.status}, kind=${briefing.data?.result?.kind ?? "n/a"}`,
  );

  const routed = await call("/api/hq", {
    method: "POST",
    body: JSON.stringify({
      action: "command",
      text: "Technology, list the top three technical risks right now and what you recommend.",
      awaitResult: true,
    }),
  });
  record(
    "CEO command routed to a director and answered",
    routed.status === 200 &&
      routed.data?.result?.department === "technology" &&
      ["completed", "waiting"].includes(routed.data?.execution?.outcome),
    `HTTP ${routed.status}, department=${routed.data?.result?.department ?? "n/a"}, outcome=${
      routed.data?.execution?.outcome ?? "n/a"
    }`,
  );

  // 5. Persistence after a reload ------------------------------------------
  const marketingThread = await call("/api/hq?view=department&department=marketing", {
    method: "GET",
  });
  const marketingMessages = marketingThread.data?.department?.messages || [];
  const ceoAsk = marketingMessages.find((message) => message.fromRole === "ceo");
  const directorReply = marketingMessages.find(
    (message) => message.fromRole === "agent" && message.body.length > 40,
  );
  record(
    "marketing thread kept both messages",
    Boolean(ceoAsk && directorReply),
    `${marketingMessages.length} messages`,
  );

  const financeThread = await call("/api/hq?view=department&department=finance", {
    method: "GET",
  });
  const financeReply = (financeThread.data?.department?.messages || []).find(
    (message) => message.fromRole === "agent" && message.body.length > 40,
  );
  record("finance thread kept the reply", Boolean(financeReply));

  // 6. Activity and audit ---------------------------------------------------
  const activity = marketingThread.data?.department?.activity || [];
  record(
    "activity records the request and the response",
    activity.some((entry) => /asked/i.test(entry.summary)) &&
      activity.some((entry) => /replied|reply/i.test(entry.summary)),
    `${activity.length} entries`,
  );

  const audit = await call("/api/hq?view=audit", { method: "GET" });
  const auditRows = audit.data?.audit || [];
  record(
    "audit records the conversation request",
    auditRows.some((entry) => entry.action === "hq.conversation.request"),
    `${auditRows.length} rows`,
  );
  const providers = await call("/api/hq?view=providers", { method: "GET" });
  record(
    "no paid AI usage",
    providers.data?.gateway?.spendCeilingMicros === 0,
    `ceiling=${providers.data?.gateway?.spendCeilingMicros ?? "n/a"}`,
  );

  // 7. Duplicate protection -------------------------------------------------
  const first = await ask("operations", "Name the biggest operational risk this week.");
  const id = first.data?.result?.requestId;
  const before = await call("/api/hq?view=department&department=operations", {
    method: "GET",
  });
  const duplicate = await call("/api/hq", {
    method: "POST",
    body: JSON.stringify({
      action: "ask-director",
      department: "operations",
      body: "Name the biggest operational risk this week.",
      requestId: id,
    }),
  });
  const after = await call("/api/hq?view=department&department=operations", {
    method: "GET",
  });
  record(
    "a repeated request id creates no second task",
    duplicate.data?.result?.duplicate === true &&
      (after.data?.department?.tasks || []).length ===
        (before.data?.department?.tasks || []).length,
    `duplicate=${duplicate.data?.result?.duplicate}, tasks=${
      (after.data?.department?.tasks || []).length
    }`,
  );

  const failures = results.filter((entry) => !entry.ok);
  console.log(`\n${results.length - failures.length}/${results.length} checks passed`);
  if (failures.length) {
    console.log("FAILURES:", failures.map((entry) => entry.name).join(", "));
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error("RUN FAILED", error);
  process.exitCode = 1;
});
