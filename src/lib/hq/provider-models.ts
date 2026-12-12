/**
 * The single source of truth for HQ AI model identifiers and provider errors.
 * Pure and dependency-free so it can be audited and tested without a database.
 *
 * Groq retired llama-3.3-70b-versatile on 16 August 2026. HQ's default Groq
 * model is openai/gpt-oss-120b. A 404 from Groq almost always means "that model
 * is gone", not "your key is bad", so failures are classified before they are
 * reported.
 */

export const hqProviders = ["gemini", "groq"] as const;
export type HqProvider = (typeof hqProviders)[number];

export function providerLabel(provider: HqProvider) {
  return provider === "groq" ? "Groq" : "Google Gemini";
}

/** The active Groq chat model for Zenvio. */
export const GROQ_DEFAULT_MODEL = "openai/gpt-oss-120b";

/**
 * Models HQ will use on each provider without a discovery round trip. Anything
 * else must be verified against the provider's own model list before it can be
 * activated, so retiring a model never requires a code change to recover.
 */
const catalogs: Record<HqProvider, readonly string[]> = {
  groq: [GROQ_DEFAULT_MODEL, "openai/gpt-oss-20b"],
  gemini: ["gemini-2.5-flash", "gemini-2.0-flash", "gemini-2.5-flash-lite"],
};

/** Groq model identifiers that no longer exist. They can never be selected. */
export const retiredModelIds = [
  "llama-3.3-70b-versatile",
  "llama-3.1-8b-instant",
  "llama-3.1-70b-versatile",
  "llama-3.1-405b-reasoning",
  "llama3-70b-8192",
  "llama3-8b-8192",
  "llama3-groq-70b-8192-tool-use-preview",
  "llama3-groq-8b-8192-tool-use-preview",
  "llama-3.2-1b-preview",
  "llama-3.2-3b-preview",
  "llama-3.2-11b-vision-preview",
  "llama-3.2-90b-vision-preview",
  "mixtral-8x7b-32768",
  "gemma-7b-it",
  "gemma2-9b-it",
  "qwen-2.5-32b",
  "qwen-2.5-coder-32b",
  "deepseek-r1-distill-llama-70b",
  "deepseek-r1-distill-qwen-32b",
  "llama-guard-3-8b",
] as const;

const retired = new Set(retiredModelIds.map((model) => model.toLowerCase()));

export function defaultModelFor(provider: HqProvider): string {
  return provider === "groq" ? GROQ_DEFAULT_MODEL : catalogs.gemini[0];
}

export function catalogFor(provider: HqProvider): string[] {
  return catalogs[provider].filter((model) => !isRetiredModel(model));
}

export function isRetiredModel(model: string): boolean {
  return retired.has(String(model || "").trim().toLowerCase());
}

/** A message that names the replacement instead of blaming the API key. */
export function retiredModelNotice(model: string): string {
  if (model.trim().toLowerCase() === "llama-3.3-70b-versatile")
    return `“llama-3.3-70b-versatile” was retired by Groq on 16 August 2026. Use ${GROQ_DEFAULT_MODEL}.`;
  return `“${model}” is a retired Groq model and cannot be used. Use ${GROQ_DEFAULT_MODEL} or another model from the live catalog.`;
}

export function isReasoningModel(model: string): boolean {
  return /^openai\/gpt-oss/i.test(model.trim());
}

/**
 * Groq's chat body. Reasoning models take max_completion_tokens (max_tokens is
 * deprecated) and a supported reasoning_effort; other models keep temperature.
 */
export function groqChatBody(input: {
  model: string;
  system: string;
  prompt: string;
  maxTokens: number;
  temperature?: number;
}) {
  const body: Record<string, unknown> = {
    model: input.model,
    messages: [
      { role: "system", content: input.system },
      { role: "user", content: input.prompt },
    ],
    max_completion_tokens: input.maxTokens,
  };
  if (isReasoningModel(input.model)) {
    body.reasoning_effort = "low";
    body.reasoning_format = "hidden";
  } else {
    body.temperature = input.temperature ?? 0.4;
  }
  return body;
}

/* ------------------------------------------------------- provider failures */

export type ProviderFailureKind =
  | "invalid_auth"
  | "forbidden"
  | "model_unavailable"
  | "bad_request"
  | "rate_limited"
  | "provider_outage"
  | "timeout"
  | "network"
  | "unknown";

/**
 * Classify a provider response. A 404 or a "model does not exist" body is a
 * model problem; only 401 is an authentication problem.
 */
export function classifyProviderFailure(
  status: number,
  body = "",
): ProviderFailureKind {
  const text = String(body || "").toLowerCase();
  if (status === 401) return "invalid_auth";
  if (status === 403) return "forbidden";
  if (status === 404) return "model_unavailable";
  if (status === 400 || status === 422) {
    if (
      /model/.test(text) &&
      /(decommission|deprecat|does not exist|not found|not support|unavailable|access to)/.test(
        text,
      )
    )
      return "model_unavailable";
    return "bad_request";
  }
  if (status === 429) return "rate_limited";
  if (status >= 500) return "provider_outage";
  return "unknown";
}

export function classifyThrownFailure(error: unknown): ProviderFailureKind {
  const name = (error as { name?: string } | null)?.name || "";
  if (name === "TimeoutError" || name === "AbortError") return "timeout";
  return "network";
}

/** True only for failures worth one automatic retry. Never retry a 4xx. */
export function isRetryableFailure(kind: ProviderFailureKind): boolean {
  return kind === "provider_outage" || kind === "timeout" || kind === "network";
}

export function providerFailureMessage(
  kind: ProviderFailureKind,
  input: {
    provider: HqProvider;
    model?: string | null;
    status?: number;
    detail?: string | null;
    timeoutMs?: number;
  },
): string {
  const label = providerLabel(input.provider);
  const model = input.model ? `“${input.model}”` : "the model";
  const detail = (input.detail || "").replace(/\s+/g, " ").trim().slice(0, 300);
  const suffix = detail ? ` Provider detail: ${detail}` : "";
  switch (kind) {
    case "invalid_auth":
      return `${label} rejected the API key (HTTP 401). Replace the key in Admin → Connections.${suffix}`;
    case "forbidden":
      return `${label} refused access to ${model} (HTTP 403). The key is valid but this model or endpoint is not permitted for it.${suffix}`;
    case "model_unavailable":
      return `The model ${model} is not available from ${label}${
        input.status ? ` (HTTP ${input.status})` : ""
      }. It was probably retired. Pick another model from the live catalog.${suffix}`;
    case "bad_request":
      return `${label} rejected the request${
        input.status ? ` (HTTP ${input.status})` : ""
      }.${suffix || " Check the model and its parameters."}`;
    case "rate_limited":
      return `${label} rate limited this request (HTTP 429). Work is queued and retried after the cooling-off period.${suffix}`;
    case "provider_outage":
      return `${label} is unavailable right now${
        input.status ? ` (HTTP ${input.status})` : ""
      }. Work is queued and retried later.${suffix}`;
    case "timeout":
      return `The ${label} request timed out after ${Math.round(
        (input.timeoutMs ?? 0) / 1000,
      )}s. Work is queued and retried later.`;
    case "network":
      return `${label} could not be reached. Check the network path and retry.${suffix}`;
    default:
      return `${label} returned an unexpected response${
        input.status ? ` (HTTP ${input.status})` : ""
      }.${suffix}`;
  }
}

/** Reasonable next step shown next to a failure. */
export function providerRemediation(kind: ProviderFailureKind): string {
  switch (kind) {
    case "invalid_auth":
      return "Replace the key in Admin → Connections, then test again.";
    case "forbidden":
      return "Check the key's permissions, or choose another model.";
    case "model_unavailable":
      return "Fetch the model list and activate an available model.";
    case "bad_request":
      return "Test a different model to see whether the request shape is the cause.";
    case "rate_limited":
      return "No action needed. Queued work resumes after the cooldown.";
    case "provider_outage":
      return "No action needed unless it persists.";
    case "timeout":
    case "network":
      return "Retry later. Queued work is preserved.";
    default:
      return "Check the provider status page.";
  }
}
