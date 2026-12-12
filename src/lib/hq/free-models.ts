/**
 * Free-tier provider policy. Pure and dependency-free so it can be tested and
 * audited without a database. There is no code path from here to a paid model.
 *
 * Model identifiers live in ./provider-models so no feature hardcodes its own.
 */
import { HqPolicyError } from "./policy";
import {
  catalogFor,
  defaultModelFor,
  hqProviders,
  isRetiredModel,
  retiredModelNotice,
  type HqProvider,
} from "./provider-models";

export { hqProviders, type HqProvider } from "./provider-models";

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

/**
 * The static allowlist for a provider: its catalog plus any environment
 * override. Retired identifiers are dropped even when the environment still
 * lists them, so a stale variable cannot revive a dead model.
 */
export function freeModels(
  provider: HqProvider,
  env: Record<string, string | undefined> = process.env,
): string[] {
  const raw =
    provider === "gemini" ? env.HQ_GEMINI_FREE_MODELS : env.HQ_GROQ_FREE_MODELS;
  const configured = (raw || "")
    .split(",")
    .map((model) => model.trim())
    .filter(Boolean)
    .filter((model) => !isRetiredModel(model));
  const models = configured.length ? configured : catalogFor(provider);
  const fallback = defaultModelFor(provider);
  return models.includes(fallback) ? models : [fallback, ...models];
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
  if (isRetiredModel(model))
    throw new HqPolicyError(retiredModelNotice(model), 400, "model_retired");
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
