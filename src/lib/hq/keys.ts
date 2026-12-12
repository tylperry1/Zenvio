/**
 * Provider key resolution. The encrypted Integration Vault wins; the process
 * environment is the fallback. A key is never returned to a client and never
 * logged.
 */
import { integrationValue } from "../platform-settings";
import type { HqProvider } from "./provider-models";

const keyNames = {
  gemini: "GEMINI_API_KEY",
  groq: "GROQ_API_KEY",
} as const;

export async function providerKey(provider: HqProvider): Promise<string> {
  const name = keyNames[provider];
  try {
    return (await integrationValue(name)).trim();
  } catch {
    return (process.env[name] || "").trim();
  }
}

export async function providerConfigured(provider: HqProvider) {
  return Boolean(await providerKey(provider));
}
