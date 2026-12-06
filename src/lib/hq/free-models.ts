/**
 * Free-tier provider policy. Pure and dependency-free so it can be tested and
 * audited without a database. There is no code path from here to a paid model.
 */
import { HqPolicyError } from "./policy";

export const hqProviders = ["gemini", "groq"] as const;
export type HqProvider = (typeof hqProviders)[number];

/** Providers HQ refuses outright. They bill per token and are not permitted. */
export const blockedPaidProviders = [
  "openai",
  "anthropic",
  "azure",
  "vertex",
  "bedrock",
  "mistral",
  "cohere",
  "perplexity",
  "together",
  "fireworks",
  "replicate",
] as const;

const defaultFreeModels: Record<HqProvider, readonly string[]> = {
  gemini: ["gemini-2.5-flash", "gemini-2.0-flash", "gemini-2.5-flash-lite"],
  groq: ["llama-3.3-70b-versatile", "llama-3.1-8b-instant"],
};

export function freeModels(
  provider: HqProvider,
  env: Record<string, string | undefined> = process.env,
): string[] {
  const configured = (
    provider === "gemini"
      ? env.HQ_GEMINI_FREE_MODELS
      : env.HQ_GROQ_FREE_MODELS
  )
    ?.split(",")
    .map((model) => model.trim())
    .filter(Boolean);
  return configured?.length ? configured : [...defaultFreeModels[provider]];
}

export function assertFreeProvider(provider: string): asserts provider is HqProvider {
  if ((blockedPaidProviders as readonly string[]).includes(provider))
    throw new HqPolicyError(
      `${provider} is a paid provider and is blocked. HQ uses free-tier providers only.`,
      403,
      "paid_ai_blocked",
    );
  if (!(hqProviders as readonly string[]).includes(provider))
    throw new HqPolicyError(
      "Unknown AI provider. Only the configured free providers are allowed.",
      403,
      "paid_ai_blocked",
    );
}

export function assertFreeModel(provider: HqProvider, model: string): void {
  assertFreeProvider(provider);
  if (!freeModels(provider).includes(model))
    throw new HqPolicyError(
      `Model “${model}” is not on the ${provider} free allowlist. Paid models are blocked.`,
      403,
      "paid_ai_blocked",
    );
}

/** True only when every configured provider is a free provider. */
export function isFreeConfiguration(providers: readonly string[]): boolean {
  return providers.every((provider) =>
    (hqProviders as readonly string[]).includes(provider),
  );
}
