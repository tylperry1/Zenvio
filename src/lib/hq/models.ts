/**
 * Live model discovery and the stored model catalog.
 *
 * Identifiers are never hardcoded in a feature. The static catalog supplies a
 * safe default; every other model must be returned by the provider's own list
 * endpoint, verified, and then activated by the Master Admin. Retired IDs are
 * rejected everywhere.
 */
import { getPool } from "../db";
import { providerKey } from "./keys";
import { HqPolicyError } from "./policy";
import { recordActivity, recordAudit } from "./records";
import {
  catalogFor,
  classifyProviderFailure,
  classifyThrownFailure,
  defaultModelFor,
  isRetiredModel,
  providerFailureMessage,
  providerLabel,
  providerRemediation,
  retiredModelIds,
  retiredModelNotice,
  type HqProvider,
  type ProviderFailureKind,
} from "./provider-models";

import type { HqSettings } from "./config";

export { retiredModelIds };

/** The model a provider is currently configured to serve, if any. */
export function requestedModelFor(
  settings: HqSettings,
  provider: HqProvider,
): string | null {
  if (settings.provider_primary === provider) return settings.model_primary;
  if (settings.provider_secondary === provider) return settings.model_secondary;
  return null;
}

export type ModelStatus = "available" | "unverified" | "unavailable" | "retired";

export type ProviderModel = {
  provider: HqProvider;
  model: string;
  status: ModelStatus;
  contextWindow: number | null;
  ownedBy: string | null;
  checkedAt: string | null;
};

type ModelRow = {
  provider: HqProvider;
  model: string;
  status: ModelStatus;
  context_window: number | string | null;
  owned_by: string | null;
  checked_at: Date | string | null;
};

const iso = (value: Date | string | null) =>
  value ? new Date(value).toISOString() : null;

/**
 * The catalog as approved for routing: the static list plus everything the
 * provider reported as available. A missing table (before the migration) falls
 * back to the static list instead of breaking the worker.
 */
export async function approvedModelIds(provider: HqProvider): Promise<string[]> {
  const catalog = catalogFor(provider);
  let discovered: string[] = [];
  try {
    const { rows } = await getPool().query<{ model: string }>(
      "select model from hq.provider_models where provider = $1 and status = 'available'",
      [provider],
    );
    discovered = rows.map((row) => row.model);
  } catch {
    discovered = [];
  }
  return [...new Set([...catalog, ...discovered])].filter(
    (model) => !isRetiredModel(model),
  );
}

export async function isApprovedModel(
  provider: HqProvider,
  model: string,
): Promise<boolean> {
  if (isRetiredModel(model)) return false;
  return (await approvedModelIds(provider)).includes(model);
}

/** One explicitly approved alternative on the same provider, or null. */
export async function fallbackModel(
  provider: HqProvider,
  failedModel: string,
): Promise<string | null> {
  const approved = await approvedModelIds(provider);
  const alternative = approved.find(
    (model) => model !== failedModel && catalogFor(provider).includes(model),
  );
  return alternative ?? null;
}

export function isModelStatus(value: unknown): value is ModelStatus {
  return (
    value === "available" ||
    value === "unverified" ||
    value === "unavailable" ||
    value === "retired"
  );
}

/** The stored catalog merged with the static one, retired IDs flagged. */
export async function listProviderModels(
  provider?: HqProvider,
): Promise<ProviderModel[]> {
  let rows: ModelRow[] = [];
  try {
    const result = await getPool().query<ModelRow>(
      `select provider, model, status, context_window, owned_by, checked_at
         from hq.provider_models
        ${provider ? "where provider = $1" : ""}
        order by provider, model`,
      provider ? [provider] : [],
    );
    rows = result.rows;
  } catch {
    rows = [];
  }

  const byKey = new Map(rows.map((row) => [`${row.provider}:${row.model}`, row]));
  const models: ProviderModel[] = [];
  for (const current of provider ? [provider] : (["gemini", "groq"] as const)) {
    for (const model of catalogFor(current)) {
      const row = byKey.get(`${current}:${model}`);
      byKey.delete(`${current}:${model}`);
      models.push({
        provider: current,
        model,
        status: row?.status ?? "unverified",
        contextWindow: row?.context_window ? Number(row.context_window) : null,
        ownedBy: row?.owned_by ?? null,
        checkedAt: iso(row?.checked_at ?? null),
      });
    }
  }
  for (const row of byKey.values()) {
    models.push({
      provider: row.provider,
      model: row.model,
      status: isRetiredModel(row.model) ? "retired" : row.status,
      contextWindow: row.context_window ? Number(row.context_window) : null,
      ownedBy: row.owned_by,
      checkedAt: iso(row.checked_at),
    });
  }
  return models;
}

export type ModelRefreshResult = {
  provider: HqProvider;
  models: ProviderModel[];
  fetchedAt: string;
  count: number;
};

/**
 * GET https://api.groq.com/openai/v1/models with the vault key, then store the
 * result. Availability is the provider's own `active` flag, never a guess.
 */
export async function refreshProviderModels(
  provider: HqProvider,
  actor: string,
): Promise<ModelRefreshResult> {
  if (provider !== "groq")
    throw new HqPolicyError(
      `${providerLabel(provider)} model discovery is not enabled. The configured list is shown instead.`,
      400,
      "unsupported",
    );

  const key = await providerKey(provider);
  if (!key)
    throw new HqPolicyError(
      "Add a Groq API key in Admin → Connections before fetching models.",
      400,
      "not_configured",
    );

  let response: Response;
  try {
    response = await fetch("https://api.groq.com/openai/v1/models", {
      method: "GET",
      headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
      signal: AbortSignal.timeout(15000),
    });
  } catch (error) {
    const kind = classifyThrownFailure(error);
    const message = providerFailureMessage(kind, {
      provider,
      timeoutMs: 15000,
    });
    await recordAudit(actor, "hq.provider.models.refresh", provider, {
      ok: false,
      kind,
    });
    throw new HqPolicyError(`${message} ${providerRemediation(kind)}`, 502, kind);
  }

  const raw = await response.text().catch(() => "");
  if (!response.ok) {
    const kind = classifyProviderFailure(response.status, raw);
    const message = providerFailureMessage(kind, {
      provider,
      status: response.status,
      detail: raw.slice(0, 300),
    });
    await recordAudit(actor, "hq.provider.models.refresh", provider, {
      ok: false,
      kind,
      status: response.status,
    });
    throw new HqPolicyError(
      `${message} ${providerRemediation(kind)}`,
      response.status === 429 ? 429 : 502,
      kind,
    );
  }

  let data: any = null;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    data = null;
  }
  const entries = Array.isArray(data?.data) ? data.data : [];
  if (!entries.length)
    throw new HqPolicyError(
      "Groq returned an empty model list. The key may not be authorised for chat models.",
      502,
      "provider_error",
    );

  const usable = entries
    .map((entry: any) => ({
      model: String(entry?.id || "").trim(),
      active: entry?.active !== false,
      contextWindow: Number.isFinite(Number(entry?.context_window))
        ? Number(entry.context_window)
        : null,
      ownedBy: typeof entry?.owned_by === "string" ? entry.owned_by : null,
    }))
    .filter((entry: { model: string }) => entry.model && !isRetiredModel(entry.model));

  const client = await getPool().connect();
  try {
    await client.query("begin");
    for (const entry of usable) {
      await client.query(
        `insert into hq.provider_models(provider, model, status, context_window, owned_by, source, checked_at)
         values ($1, $2, $3, $4, $5, 'groq', now())
         on conflict (provider, model) do update
           set status = excluded.status,
               context_window = excluded.context_window,
               owned_by = excluded.owned_by,
               source = 'groq',
               checked_at = now()`,
        [
          provider,
          entry.model,
          entry.active ? "available" : "unavailable",
          entry.contextWindow,
          entry.ownedBy,
        ],
      );
    }
    if (usable.length) {
      await client.query(
        `update hq.provider_models
            set status = 'unavailable', checked_at = now()
          where provider = $1 and source = 'groq'
            and model <> all($2::text[])`,
        [provider, usable.map((entry: { model: string }) => entry.model)],
      );
    }
    await client.query("commit");
  } catch (error) {
    await client.query("rollback").catch(() => null);
    throw error;
  } finally {
    client.release();
  }

  const models = await listProviderModels(provider);
  const available = models.filter((row) => row.status === "available");
  await recordAudit(actor, "hq.provider.models.refresh", provider, {
    ok: true,
    available: available.length,
    total: models.length,
    default: defaultModelFor(provider),
  });
  await recordActivity({
    kind: "provider_models_refreshed",
    actorRole: "system",
    summary: `${available.length} ${providerLabel(provider)} models are available.`,
    metadata: { provider },
  });
  return {
    provider,
    models,
    count: available.length,
    fetchedAt: new Date().toISOString(),
  };
}

/**
 * Refuse activation of a model the provider has not confirmed. Gemini keeps its
 * curated list; Groq must have reported the model as available.
 */
export async function assertActivatableModel(
  provider: HqProvider,
  model: string,
): Promise<void> {
  if (isRetiredModel(model))
    throw new HqPolicyError(retiredModelNotice(model), 400, "model_retired");

  if (provider === "gemini") {
    if (!catalogFor("gemini").includes(model))
      throw new HqPolicyError(
        `“${model}” is not a configured Gemini model.`,
        400,
        "model_unavailable",
      );
    return;
  }

  const skipDiscovery =
    process.env.HQ_SKIP_MODEL_DISCOVERY === "1" || !process.env.DATABASE_URL;
  if (skipDiscovery) {
    if (!catalogFor(provider).includes(model))
      throw new HqPolicyError(
        `“${model}” is not a configured ${providerLabel(provider)} model.`,
        400,
        "model_unavailable",
      );
    return;
  }

  const models = await listProviderModels(provider);
  const entry = models.find((row) => row.model === model);
  if (!entry)
    throw new HqPolicyError(
      `“${model}” is not in the ${providerLabel(provider)} catalog. Fetch the model list first.`,
      400,
      "model_unavailable",
    );
  if (entry.status === "retired")
    throw new HqPolicyError(retiredModelNotice(model), 400, "model_retired");
  if (entry.status !== "available")
    throw new HqPolicyError(
      `“${model}” is not confirmed available on ${providerLabel(
        provider,
      )} yet. Fetch the model list, test it, then activate it.`,
      400,
      "model_unavailable",
    );
}

/**
 * Record that the worker moved from one model to another. The switch is always
 * visible to the Master Admin; nothing changes silently.
 */
export async function recordModelFallback(input: {
  provider: HqProvider;
  from: string;
  to: string;
  kind: ProviderFailureKind;
  message: string;
}): Promise<void> {
  const label = providerLabel(input.provider);
  try {
    await recordAudit("hq.worker", "hq.provider.fallback", input.provider, input);
    await recordActivity({
      kind: "provider_fallback",
      actorRole: "system",
      summary: `${label} model “${input.from}” failed (${input.kind}); switched to “${input.to}”.`,
      metadata: input,
    });
  } catch {
    // A missing audit row must never stop authorised work.
  }
}
