/**
 * Zenvio HQ AI gateway — free tier only, quota aware, no paid fallback.
 *
 * Every request is redacted, metered and attributed to a provider/model/day.
 * When capacity is unavailable the gateway returns a structured failure; it
 * never throws its way into a paid provider and never reports work as done.
 */
import { getPool } from "../db";
import {
  assertFreeModel,
  assertFreeProvider,
  freeModels,
  providerConfigured,
  providerKey,
  readSettings,
  type HqProvider,
} from "./config";
import { assertNoAiSpend, HqPolicyError } from "./policy";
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
};

export type GatewayOutcome = GatewaySuccess | GatewayFailure;

const FEATURE_NAME = "Zenvio HQ";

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

type ResolvedRoute = { provider: HqProvider; model: string };

async function resolveRoute(): Promise<ResolvedRoute | GatewayFailure> {
  const settings = await readSettings();
  if (!settings.ai_enabled)
    return {
      ok: false,
      reason: "not_configured",
      message: "AI execution is turned off in HQ Settings.",
    };
  const candidates: { provider: HqProvider; model: string | null }[] = [
    { provider: settings.provider_primary, model: settings.model_primary },
    { provider: settings.provider_secondary ?? settings.provider_primary, model: settings.model_secondary },
  ];
  for (const candidate of candidates) {
    if (!candidate.model) continue;
    try {
      assertFreeProvider(candidate.provider);
      assertFreeModel(candidate.provider, candidate.model);
    } catch {
      // A model that is not on the free allowlist is skipped, not downgraded to a paid one.
      continue;
    }
    if (await providerConfigured(candidate.provider))
      return { provider: candidate.provider, model: candidate.model };
  }
  return {
    ok: false,
    reason: "not_configured",
    message:
      "No free AI provider is configured. Add a Gemini (or Groq) key in Admin → Connections and confirm a free model in HQ Settings. Work stays queued; no paid provider is used.",
  };
}

export type GenerateInput = {
  system: string;
  prompt: string;
  maxOutputTokens?: number;
};

export async function generateText(input: GenerateInput): Promise<GatewayOutcome> {
  // Never contact a provider when any paid-mode switch exists in the environment.
  if (process.env.HQ_PAID_AI_ENABLED)
    return {
      ok: false,
      reason: "paid_blocked",
      message: "HQ_PAID_AI_ENABLED is not supported. HQ refuses paid AI usage.",
    };
  const route = await resolveRoute();
  if ("ok" in route) return route;

  let settings;
  try {
    settings = await readSettings();
  } catch {
    return {
      ok: false,
      reason: "not_configured",
      message: "HQ settings are unavailable.",
    };
  }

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
      message: "The selected provider has no key.",
    };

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
              signal: AbortSignal.timeout(60000),
            },
          )
        : await fetch("https://api.groq.com/openai/v1/chat/completions", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${key}`,
            },
            body: JSON.stringify({
              model,
              messages: [
                { role: "system", content: redactedSystem.text },
                { role: "user", content: redactedPrompt.text },
              ],
              max_tokens: maxOutputTokens,
              temperature: 0.4,
            }),
            signal: AbortSignal.timeout(60000),
          });
  } catch {
    const message = `${FEATURE_NAME}: the ${provider} request timed out or could not be sent.`;
    await recordFailure(provider, model, message);
    return { ok: false, reason: "provider_error", message };
  }

  if (response.status === 429) {
    const until = cooldownRetryAt();
    await markCooldown(provider, model, until);
    await recordFailure(provider, model, "Provider rate limited the request (429).");
    return {
      ok: false,
      reason: "rate_limited",
      message: `The ${provider} free tier rate limited this request. Work is queued until ${new Date(
        until,
      ).toUTCString()}.`,
      retryAt: until,
    };
  }

  if (!response.ok) {
    const message = `The ${provider} free provider returned HTTP ${response.status}. No fallback was attempted.`;
    await recordFailure(provider, model, message);
    return { ok: false, reason: "provider_error", message };
  }

  let data: any;
  try {
    data = await response.json();
  } catch {
    await recordFailure(provider, model, "Provider returned unreadable JSON.");
    return {
      ok: false,
      reason: "provider_error",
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
    text = String(data?.choices?.[0]?.message?.content || "").trim();
    inputTokens = Number(data?.usage?.prompt_tokens || 0);
    outputTokens = Number(data?.usage?.completion_tokens || 0);
  }

  if (!Number.isSafeInteger(inputTokens) || inputTokens < 0) inputTokens = 0;
  if (!Number.isSafeInteger(outputTokens) || outputTokens < 0) outputTokens = 0;

  await recordTokens(provider, model, inputTokens, outputTokens);

  if (!text) {
    await recordFailure(provider, model, "Empty completion.");
    return {
      ok: false,
      reason: "provider_error",
      message: "The provider returned an empty response.",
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
    const models = freeModels(provider);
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
      label: provider === "gemini" ? "Google Gemini" : "Groq",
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
      models.includes(scheduledModel) &&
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
