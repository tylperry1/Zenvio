/**
 * Zenvio HQ AI gateway — free tier only, quota aware, no paid fallback.
 *
 * Every request is redacted, metered and attributed to a provider/model/day.
 * When capacity is unavailable the gateway returns a structured failure; it
 * never throws its way into a paid provider and never reports work as done.
 *
 * Failures are classified (401, 403, 404, 429, 5xx, timeout) before anything is
 * reported, so a retired model is never described as a bad API key.
 */
import { getPool } from "../db";
import {
  assertFreeProvider,
  providerConfigured,
  providerKey,
  readSettings,
  type HqSettings,
  type HqProvider,
} from "./config";
import {
  fallbackModel,
  isApprovedModel,
  recordModelFallback,
  requestedModelFor,
} from "./models";
import { assertNoAiSpend, HqPolicyError } from "./policy";
import {
  catalogFor,
  classifyProviderFailure,
  classifyThrownFailure,
  groqChatBody,
  isRetryableFailure,
  providerFailureMessage,
  providerLabel,
  providerRemediation,
  type ProviderFailureKind,
} from "./provider-models";
import { redactSensitive } from "./redact";

export { redactSensitive } from "./redact";

export type GatewayFailureReason =
  | "paid_blocked"
  | "not_configured"
  | "quota_exhausted"
  | "rate_limited"
  | "provider_error";

export type GatewaySuccess = {
  ok: true;
  text: string;
  provider: HqProvider;
  model: string;
  inputTokens: number;
  outputTokens: number;
  redactions: number;
  costMicros: 0;
};

export type GatewayFailure = {
  ok: false;
  reason: GatewayFailureReason;
  message: string;
  retryAt?: string;
  /** The precise provider failure, used to decide whether a switch is safe. */
  kind?: ProviderFailureKind;
};

export type GatewayOutcome = GatewaySuccess | GatewayFailure;

const FEATURE_NAME = "Zenvio HQ";
const PROVIDER_TIMEOUT_MS = 60000;
const RETRY_DELAY_MS = 400;
const MAX_ATTEMPTS = 3;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function retryAtNextUtcDay() {
  const now = new Date();
  const next = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 2, 0),
  );
  return next.toISOString();
}

function cooldownRetryAt() {
  const seconds = Math.min(
    86400,
    Math.max(60, Number(process.env.HQ_QUOTA_COOLDOWN_SECONDS || 900)),
  );
  return new Date(Date.now() + seconds * 1000).toISOString();
}

async function todayUsage(provider: HqProvider, model: string) {
  const { rows } = await getPool().query<{
    requests: number;
    input_tokens: string;
    output_tokens: string;
    quota_limited_until: Date | null;
    failures: number;
  }>(
    `select requests, input_tokens, output_tokens, quota_limited_until, failures
       from hq.provider_usage where provider = $1 and model = $2 and day = current_date`,
    [provider, model],
  );
  return rows[0] || null;
}

class QuotaBlocked extends Error {
  constructor(public retryAt: string, message: string) {
    super(message);
  }
}

/**
 * Reserve one request atomically. The counter increments even when the request
 * is refused, so a malfunctioning worker cannot hammer the provider.
 */
async function reserveRequest(
  provider: HqProvider,
  model: string,
  requestLimit: number,
): Promise<void> {
  const { rows } = await getPool().query<{
    requests: number;
    quota_limited_until: Date | null;
  }>(
    `insert into hq.provider_usage(provider, model, day, requests)
     values ($1, $2, current_date, 1)
     on conflict (provider, model, day)
       do update set requests = hq.provider_usage.requests + 1, updated_at = now()
     returning requests, quota_limited_until`,
    [provider, model],
  );
  const row = rows[0];
  if (row?.quota_limited_until && new Date(row.quota_limited_until).getTime() > Date.now()) {
    throw new QuotaBlocked(
      new Date(row.quota_limited_until).toISOString(),
      `${provider} is paused after a rate limit. Work is queued until ${new Date(
        row.quota_limited_until,
      ).toUTCString()}.`,
    );
  }
  if (row.requests > requestLimit) {
    const retryAt = retryAtNextUtcDay();
    await getPool().query(
      `update hq.provider_usage set quota_limited_until = $3, updated_at = now()
        where provider = $1 and model = $2 and day = current_date`,
      [provider, model, retryAt],
    );
    throw new QuotaBlocked(
      retryAt,
      `The daily free request limit (${requestLimit}) is reached. Autonomous work is queued until the UTC day resets.`,
    );
  }
}

async function recordTokens(
  provider: HqProvider,
  model: string,
  inputTokens: number,
  outputTokens: number,
) {
  await getPool().query(
    `update hq.provider_usage
        set input_tokens = input_tokens + $3,
            output_tokens = output_tokens + $4,
            updated_at = now()
      where provider = $1 and model = $2 and day = current_date`,
    [provider, model, inputTokens, outputTokens],
  );
}

async function recordFailure(provider: HqProvider, model: string, message: string) {
  await getPool().query(
    `update hq.provider_usage
        set failures = failures + 1, last_error = $3, updated_at = now()
      where provider = $1 and model = $2 and day = current_date`,
    [provider, model, message.slice(0, 300)],
  );
}

async function markCooldown(provider: HqProvider, model: string, until: string) {
  await getPool().query(
    `update hq.provider_usage set quota_limited_until = $3, updated_at = now()
      where provider = $1 and model = $2 and day = current_date`,
    [provider, model, until],
  );
}

function providerErrorDetail(raw: string) {
  try {
    const parsed = JSON.parse(raw);
    const message = parsed?.error?.message;
    if (typeof message === "string" && message.trim()) {
      return redactSensitive(message).text.replace(/\s+/g, " ").trim().slice(0, 300);
    }
  } catch {
    // Fall through to the truncated body.
  }
  return redactSensitive(String(raw || "").replace(/\s+/g, " ").trim()).text.slice(
    0,
    300,
  );
}

/** Map a precise provider failure onto the worker's coarse outcome. */
function reasonForKind(kind: ProviderFailureKind): GatewayFailureReason {
  switch (kind) {
    case "rate_limited":
      return "rate_limited";
    // A configuration problem: retrying cannot fix it, so the task is held.
    case "invalid_auth":
    case "forbidden":
    case "model_unavailable":
    case "bad_request":
      return "not_configured";
    default:
      return "provider_error";
  }
}

type Route = { provider: HqProvider; model: string };

/**
 * Configured routes that are currently usable: approved by the catalog or the
 * provider's own model list, with a key present.
 */
async function routeCandidates(settings: HqSettings): Promise<Route[]> {
  const wanted: { provider: HqProvider; model: string | null }[] = [
    { provider: settings.provider_primary, model: settings.model_primary },
  ];
  if (settings.provider_secondary)
    wanted.push({
      provider: settings.provider_secondary,
      model: settings.model_secondary,
    });

  const routes: Route[] = [];
  for (const candidate of wanted) {
    if (!candidate.model) continue;
    if (!(await isApprovedModel(candidate.provider, candidate.model))) continue;
    if (!(await providerConfigured(candidate.provider))) continue;
    if (
      routes.some(
        (route) =>
          route.provider === candidate.provider && route.model === candidate.model,
      )
    )
      continue;
    routes.push({ provider: candidate.provider, model: candidate.model });
  }
  return routes;
}

export type GenerateInput = {
  system: string;
  prompt: string;
  maxOutputTokens?: number;
};

/** One provider call with at most one safe retry for transient failures. */
async function attemptCompletion(
  route: Route,
  settings: HqSettings,
  input: GenerateInput,
): Promise<GatewayOutcome> {
  const { provider, model } = route;
  const redactedPrompt = redactSensitive(input.prompt);
  const redactedSystem = redactSensitive(input.system);
  const maxOutputTokens = Math.min(
    input.maxOutputTokens ?? 1400,
    settings.per_task_token_limit,
  );

  try {
    await reserveRequest(provider, model, settings.daily_request_limit);
  } catch (error) {
    if (error instanceof QuotaBlocked)
      return {
        ok: false,
        reason: "quota_exhausted",
        message: error.message,
        retryAt: error.retryAt,
      };
    return {
      ok: false,
      reason: "provider_error",
      message: "The AI usage meter could not reserve a request.",
    };
  }

  const key = await providerKey(provider);
  if (!key)
    return {
      ok: false,
      reason: "not_configured",
      message: `The selected provider (${providerLabel(provider)}) has no key.`,
    };

  let lastFailure: GatewayFailure = {
    ok: false,
    reason: "provider_error",
    message: `${FEATURE_NAME}: the ${providerLabel(provider)} request failed.`,
  };

  for (let attempt = 0; attempt < 2; attempt += 1) {
    let response: Response;
    try {
      response =
        provider === "gemini"
          ? await fetch(
              `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
                model,
              )}:generateContent`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json", "x-goog-api-key": key },
                body: JSON.stringify({
                  systemInstruction: { parts: [{ text: redactedSystem.text }] },
                  contents: [{ role: "user", parts: [{ text: redactedPrompt.text }] }],
                  generationConfig: { maxOutputTokens, temperature: 0.4 },
                }),
                signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
              },
            )
          : await fetch("https://api.groq.com/openai/v1/chat/completions", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${key}`,
              },
              body: JSON.stringify(
                groqChatBody({
                  model,
                  system: redactedSystem.text,
                  prompt: redactedPrompt.text,
                  maxTokens: maxOutputTokens,
                }),
              ),
              signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
            });
    } catch (error) {
      const kind = classifyThrownFailure(error);
      const message = providerFailureMessage(kind, {
        provider,
        model,
        timeoutMs: PROVIDER_TIMEOUT_MS,
      });
      await recordFailure(provider, model, message);
      lastFailure = { ok: false, reason: reasonForKind(kind), message, kind };
      if (attempt === 0 && isRetryableFailure(kind)) {
        await sleep(RETRY_DELAY_MS);
        continue;
      }
      return lastFailure;
    }

    if (response.status === 429) {
      const until = cooldownRetryAt();
      await markCooldown(provider, model, until);
      await recordFailure(provider, model, "Provider rate limited the request (429).");
      return {
        ok: false,
        reason: "rate_limited",
        kind: "rate_limited",
        message: `${providerFailureMessage("rate_limited", {
          provider,
          model,
        })} Work is queued until ${new Date(until).toUTCString()}.`,
        retryAt: until,
      };
    }

    if (!response.ok) {
      const raw = await response.text().catch(() => "");
      const kind = classifyProviderFailure(response.status, raw);
      const message = providerFailureMessage(kind, {
        provider,
        model,
        status: response.status,
        detail: providerErrorDetail(raw),
      });
      await recordFailure(provider, model, message);
      lastFailure = { ok: false, reason: reasonForKind(kind), message, kind };
      if (attempt === 0 && isRetryableFailure(kind)) {
        await sleep(RETRY_DELAY_MS);
        continue;
      }
      return lastFailure;
    }

    let data: any;
    try {
      data = await response.json();
    } catch {
      await recordFailure(provider, model, "Provider returned unreadable JSON.");
      return {
        ok: false,
        reason: "provider_error",
        kind: "unknown",
        message: "The provider returned an unreadable response.",
      };
    }

    let text = "";
    let inputTokens = 0;
    let outputTokens = 0;

    if (provider === "gemini") {
      const parts = data?.candidates?.[0]?.content?.parts;
      if (!Array.isArray(parts)) {
        const blocked = data?.promptFeedback?.blockReason;
        await recordFailure(
          provider,
          model,
          blocked ? `Prompt blocked: ${blocked}` : "No candidate text.",
        );
        return {
          ok: false,
          reason: "provider_error",
          message: blocked
            ? `The provider blocked this prompt (${blocked}). Reword the assignment.`
            : "The provider returned no usable text.",
        };
      }
      text = parts
        .filter((part: any) => part?.thought !== true && typeof part?.text === "string")
        .map((part: any) => part.text)
        .join("")
        .trim();
      inputTokens = Number(data?.usageMetadata?.promptTokenCount || 0);
      outputTokens = Number(
        (data?.usageMetadata?.candidatesTokenCount || 0) +
          (data?.usageMetadata?.thoughtsTokenCount || 0),
      );
    } else {
      const message = data?.choices?.[0]?.message;
      // Reasoning models can return reasoning separately; only content is the answer.
      text = String(message?.content || "").trim();
      inputTokens = Number(data?.usage?.prompt_tokens || 0);
      outputTokens =
        Number(data?.usage?.completion_tokens || 0) +
        Number(data?.usage?.completion_tokens_details?.reasoning_tokens || 0);
    }

    if (!Number.isSafeInteger(inputTokens) || inputTokens < 0) inputTokens = 0;
    if (!Number.isSafeInteger(outputTokens) || outputTokens < 0) outputTokens = 0;

    await recordTokens(provider, model, inputTokens, outputTokens);

    if (!text) {
      await recordFailure(provider, model, "Empty completion.");
      return {
        ok: false,
        reason: "provider_error",
        message:
          "The provider returned an empty response. If the model spends its budget on reasoning, raise the per-task token limit.",
      };
    }

    try {
      // Cost is fixed at zero: free tier only, and paid metering must never apply.
      if (process.env.HQ_PAID_AI_ENABLED) {
        throw new HqPolicyError(
          "HQ_PAID_AI_ENABLED is not supported. HQ refuses paid AI usage.",
          403,
          "paid_ai_blocked",
        );
      }
    } catch (error) {
      return {
        ok: false,
        reason: "paid_blocked",
        message:
          error instanceof Error ? error.message : "Paid AI usage is blocked.",
      };
    }

    // Belt and braces: the ceiling is $0 and this fails closed if that ever changes.
    assertNoAiSpend(0);
    return {
      ok: true,
      text,
      provider,
      model,
      inputTokens,
      outputTokens,
      redactions: redactedPrompt.count + redactedSystem.count,
      costMicros: 0,
    };
  }

  return lastFailure;
}

/**
 * Build the attempt plan: the configured routes, each followed by one approved
 * alternative model on the same provider. Bounded, so no retry loop can run.
 */
async function attemptPlan(routes: Route[]): Promise<Route[]> {
  const plan: Route[] = [];
  for (const route of routes) {
    plan.push(route);
    const alternative = await fallbackModel(route.provider, route.model);
    if (
      alternative &&
      !plan.some(
        (entry) => entry.provider === route.provider && entry.model === alternative,
      )
    )
      plan.push({ provider: route.provider, model: alternative });
    if (plan.length >= MAX_ATTEMPTS) break;
  }
  return plan.slice(0, MAX_ATTEMPTS);
}

export async function generateText(input: GenerateInput): Promise<GatewayOutcome> {
  // Never contact a provider when any paid-mode switch exists in the environment.
  if (process.env.HQ_PAID_AI_ENABLED)
    return {
      ok: false,
      reason: "paid_blocked",
      message: "HQ_PAID_AI_ENABLED is not supported. HQ refuses paid AI usage.",
    };

  let settings: HqSettings;
  try {
    settings = await readSettings();
  } catch {
    return {
      ok: false,
      reason: "not_configured",
      message: "HQ settings are unavailable.",
    };
  }
  if (!settings.ai_enabled)
    return {
      ok: false,
      reason: "not_configured",
      message: "AI execution is turned off in HQ Settings.",
    };

  const routes = await routeCandidates(settings);
  if (!routes.length)
    return {
      ok: false,
      reason: "not_configured",
      message: `No configured free model is ready. Add a ${providerLabel(
        settings.provider_primary,
      )} key in Admin → Connections and choose an available model in HQ → Providers. Work stays queued; no paid provider is used.`,
    };

  const plan = await attemptPlan(routes);
  let last: GatewayFailure = {
    ok: false,
    reason: "provider_error",
    message: `${FEATURE_NAME}: no attempt was made.`,
  };

  for (let index = 0; index < plan.length; index += 1) {
    const candidate = plan[index];
    const outcome = await attemptCompletion(candidate, settings, input);
    if (outcome.ok) return outcome;
    last = outcome;
    const next = plan[index + 1];
    // Only a model that no longer exists justifies trying an approved one.
    // Quota, auth and outage failures never trigger a switch.
    if (!next || outcome.kind !== "model_unavailable") break;
    await recordModelFallback({
      provider: candidate.provider,
      from: candidate.model,
      to: next.model,
      kind: outcome.kind,
      message: outcome.message,
    });
  }

  return last;
}

export type ProviderStatus = {
  provider: HqProvider;
  label: string;
  configured: boolean;
  freeModels: string[];
  today: {
    requests: number;
    inputTokens: number;
    outputTokens: number;
    failures: number;
  };
  quotaLimitedUntil: string | null;
};

export type GatewayStatus = {
  aiEnabled: boolean;
  ready: boolean;
  activeProvider: HqProvider | null;
  activeModel: string | null;
  primary: { provider: HqProvider; model: string };
  secondary: { provider: HqProvider | null; model: string | null };
  limits: { dailyRequests: number; dailyTokens: number; perTaskTokens: number };
  usedToday: { requests: number; tokens: number };
  providers: ProviderStatus[];
  paidProvidersBlocked: true;
  spendCeilingMicros: 0;
};

export async function gatewayStatus(): Promise<GatewayStatus> {
  const settings = await readSettings();
  const providers: ProviderStatus[] = [];
  let usedRequests = 0;
  let usedTokens = 0;
  let readyProvider: HqProvider | null = null;
  let readyModel: string | null = null;

  for (const provider of ["gemini", "groq"] as const) {
    const configured = await providerConfigured(provider);
    const models = catalogFor(provider);
    const rows = await getPool().query<{
      model: string;
      requests: number;
      input_tokens: string;
      output_tokens: string;
      failures: number;
      quota_limited_until: Date | null;
    }>(
      `select model, requests, input_tokens, output_tokens, failures, quota_limited_until
         from hq.provider_usage where provider = $1 and day = current_date`,
      [provider],
    );
    const today = rows.rows.reduce(
      (sum, row) => ({
        requests: sum.requests + row.requests,
        inputTokens: sum.inputTokens + Number(row.input_tokens),
        outputTokens: sum.outputTokens + Number(row.output_tokens),
        failures: sum.failures + row.failures,
      }),
      { requests: 0, inputTokens: 0, outputTokens: 0, failures: 0 },
    );
    usedRequests += today.requests;
    usedTokens += today.inputTokens + today.outputTokens;
    const quota = rows.rows
      .map((row) => row.quota_limited_until)
      .filter((value): value is Date => Boolean(value))
      .sort((a, b) => b.getTime() - a.getTime())[0];
    providers.push({
      provider,
      label: providerLabel(provider),
      configured,
      freeModels: models,
      today,
      quotaLimitedUntil: quota ? new Date(quota).toISOString() : null,
    });
    const scheduledModel =
      settings.provider_primary === provider
        ? settings.model_primary
        : settings.provider_secondary === provider
          ? settings.model_secondary
          : null;
    if (
      configured &&
      scheduledModel &&
      (await isApprovedModel(provider, scheduledModel)) &&
      !readyProvider &&
      !(quota && quota.getTime() > Date.now())
    ) {
      readyProvider = provider;
      readyModel = scheduledModel;
    }
  }

  const ready =
    settings.ai_enabled &&
    readyProvider !== null &&
    usedRequests < settings.daily_request_limit &&
    usedTokens < settings.daily_token_limit;

  return {
    aiEnabled: settings.ai_enabled,
    ready: Boolean(ready),
    activeProvider: ready ? readyProvider : null,
    activeModel: ready ? readyModel : null,
    primary: { provider: settings.provider_primary, model: settings.model_primary },
    secondary: {
      provider: settings.provider_secondary,
      model: settings.model_secondary,
    },
    limits: {
      dailyRequests: settings.daily_request_limit,
      dailyTokens: settings.daily_token_limit,
      perTaskTokens: settings.per_task_token_limit,
    },
    usedToday: { requests: usedRequests, tokens: usedTokens },
    providers,
    paidProvidersBlocked: true,
    spendCeilingMicros: 0,
  };
}

/**
 * A live connectivity probe for the providers page. It makes exactly one tiny
 * free-tier request through the same allowlist, key resolution and meters the
 * worker uses, then reports the model the provider actually served, the
 * round-trip latency and any provider error. Nothing here can reach a paid
 * provider or a paid model.
 */
export type ProviderTestResult = {
  ok: boolean;
  provider: HqProvider;
  requestedModel: string;
  model: string;
  latencyMs: number;
  output: string | null;
  reason: GatewayFailureReason | null;
  kind: ProviderFailureKind | null;
  error: string | null;
  remediation: string | null;
  retryAt: string | null;
};

async function auditProviderTest(
  actor: string,
  provider: HqProvider,
  model: string,
  ok: boolean,
  detail: string,
) {
  await getPool().query(
    `insert into hq.audit_logs(actor,action,target,detail)
     values ($1,'hq.provider.test',$2,$3)`,
    [actor, provider, JSON.stringify({ model, ok, detail })],
  );
}

export async function testProviderConnection(
  provider: HqProvider,
  actor: string,
  modelOverride?: string | null,
): Promise<ProviderTestResult> {
  assertFreeProvider(provider);
  const base: ProviderTestResult = {
    ok: false,
    provider,
    requestedModel: "",
    model: "",
    latencyMs: 0,
    output: null,
    reason: null,
    kind: null,
    error: null,
    remediation: null,
    retryAt: null,
  };

  const settings = await readSettings();
  const requested =
    (modelOverride || "").trim() ||
    requestedModelFor(settings, provider) ||
    catalogFor(provider)[0] ||
    null;
  if (!requested)
    return {
      ...base,
      reason: "not_configured",
      error: `${providerLabel(provider)} has no configured model.`,
    };
  if (!(await isApprovedModel(provider, requested)))
    return {
      ...base,
      requestedModel: requested,
      model: requested,
      reason: "not_configured",
      kind: "model_unavailable",
      error: `“${requested}” is not an approved ${providerLabel(
        provider,
      )} model. Fetch the model list and choose an available model.`,
      remediation: providerRemediation("model_unavailable"),
    };

  const key = await providerKey(provider);
  if (!key)
    return {
      ...base,
      requestedModel: requested,
      model: requested,
      reason: "not_configured",
      error: `No key is saved for ${providerLabel(provider)}. Add it in Admin → Connections.`,
    };

  const started = Date.now();
  try {
    await reserveRequest(provider, requested, settings.daily_request_limit);
  } catch (error) {
    if (error instanceof QuotaBlocked)
      return {
        ...base,
        requestedModel: requested,
        model: requested,
        latencyMs: Date.now() - started,
        reason: "quota_exhausted",
        error: error.message,
        retryAt: error.retryAt,
      };
    return {
      ...base,
      requestedModel: requested,
      model: requested,
      latencyMs: Date.now() - started,
      reason: "provider_error",
      error: "The usage meter could not reserve this probe request.",
    };
  }

  const probe = "Reply with exactly: ready";
  const system = "You are a connectivity probe. Answer with one word.";
  let response: Response;
  try {
    response =
      provider === "gemini"
        ? await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
              requested,
            )}:generateContent`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json", "x-goog-api-key": key },
              body: JSON.stringify({
                systemInstruction: { parts: [{ text: system }] },
                contents: [{ role: "user", parts: [{ text: probe }] }],
                generationConfig: { maxOutputTokens: 64, temperature: 0 },
              }),
              signal: AbortSignal.timeout(20000),
            },
          )
        : await fetch("https://api.groq.com/openai/v1/chat/completions", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
            body: JSON.stringify(
              groqChatBody({ model: requested, system, prompt: probe, maxTokens: 64, temperature: 0 }),
            ),
            signal: AbortSignal.timeout(20000),
          });
  } catch (error) {
    const kind = classifyThrownFailure(error);
    const message = providerFailureMessage(kind, {
      provider,
      model: requested,
      timeoutMs: 20000,
    });
    await recordFailure(provider, requested, message);
    await auditProviderTest(actor, provider, requested, false, kind);
    return {
      ...base,
      requestedModel: requested,
      model: requested,
      latencyMs: Date.now() - started,
      reason: reasonForKind(kind),
      kind,
      error: message,
      remediation: providerRemediation(kind),
    };
  }

  const latencyMs = Date.now() - started;
  const raw = await response.text().catch(() => "");
  let data: any = null;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    data = null;
  }

  if (!response.ok) {
    const kind = classifyProviderFailure(response.status, raw);
    const message = providerFailureMessage(kind, {
      provider,
      model: requested,
      status: response.status,
      detail: providerErrorDetail(raw),
    });
    await recordFailure(provider, requested, message);
    let retryAt: string | null = null;
    if (kind === "rate_limited") {
      retryAt = cooldownRetryAt();
      await markCooldown(provider, requested, retryAt);
    }
    await auditProviderTest(actor, provider, requested, false, `${kind} HTTP ${response.status}`);
    return {
      ...base,
      requestedModel: requested,
      model: requested,
      latencyMs,
      reason: reasonForKind(kind),
      kind,
      error: message,
      remediation: providerRemediation(kind),
      retryAt,
    };
  }

  if (!data) {
    const message = "The provider returned an unreadable response.";
    await recordFailure(provider, requested, message);
    await auditProviderTest(actor, provider, requested, false, "unreadable");
    return {
      ...base,
      requestedModel: requested,
      model: requested,
      latencyMs,
      reason: "provider_error",
      kind: "unknown",
      error: message,
      remediation: providerRemediation("unknown"),
    };
  }

  let text = "";
  let inputTokens = 0;
  let outputTokens = 0;
  let model = requested;
  if (provider === "gemini") {
    const parts = data?.candidates?.[0]?.content?.parts;
    if (Array.isArray(parts))
      text = parts
        .filter((part: any) => part?.thought !== true && typeof part?.text === "string")
        .map((part: any) => part.text)
        .join("")
        .trim();
    inputTokens = Number(data?.usageMetadata?.promptTokenCount || 0);
    outputTokens = Number(
      (data?.usageMetadata?.candidatesTokenCount || 0) +
        (data?.usageMetadata?.thoughtsTokenCount || 0),
    );
    if (typeof data?.modelVersion === "string" && data.modelVersion) model = data.modelVersion;
  } else {
    text = String(data?.choices?.[0]?.message?.content || "").trim();
    inputTokens = Number(data?.usage?.prompt_tokens || 0);
    outputTokens = Number(data?.usage?.completion_tokens || 0);
    if (typeof data?.model === "string" && data.model) model = data.model;
  }
  if (!Number.isSafeInteger(inputTokens) || inputTokens < 0) inputTokens = 0;
  if (!Number.isSafeInteger(outputTokens) || outputTokens < 0) outputTokens = 0;
  await recordTokens(provider, requested, inputTokens, outputTokens);

  if (!text) {
    const blocked = data?.promptFeedback?.blockReason;
    const message = blocked
      ? `The provider blocked the probe (${blocked}).`
      : "The provider returned an empty response.";
    await recordFailure(provider, requested, message);
    await auditProviderTest(actor, provider, requested, false, message);
    return {
      ...base,
      requestedModel: requested,
      model,
      latencyMs,
      reason: "provider_error",
      kind: blocked ? "bad_request" : "unknown",
      error: message,
      remediation: providerRemediation(blocked ? "bad_request" : "unknown"),
    };
  }

  await auditProviderTest(actor, provider, requested, true, `${latencyMs}ms`);
  return {
    ok: true,
    provider,
    requestedModel: requested,
    model,
    latencyMs,
    output: text.slice(0, 200),
    reason: null,
    kind: null,
    error: null,
    remediation: null,
    retryAt: null,
  };
}
