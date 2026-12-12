/**
 * HQ runtime configuration: a single settings row plus the free-provider
 * allowlists. Paid providers can never be selected here — the type only admits
 * the two free providers and every model must be on the free allowlist.
 */
import { getPool } from "../db";
import { assertActivatableModel } from "./models";
import { HqPolicyError } from "./policy";
import {
  assertFreeModel,
  assertFreeProvider,
  freeModels,
  hqProviders,
  type HqProvider,
} from "./free-models";

export {
  assertFreeModel,
  assertFreeProvider,
  blockedPaidProviders,
  freeModels,
  hqProviders,
  isFreeConfiguration,
  type HqProvider,
} from "./free-models";

/** Keys come from the encrypted vault first, then the process environment. */
export { providerConfigured, providerKey } from "./keys";

export type HqSettings = {
  workforce_status: "active" | "paused";
  emergency_stop: boolean;
  ai_enabled: boolean;
  provider_primary: HqProvider;
  provider_secondary: HqProvider | null;
  model_primary: string;
  model_secondary: string | null;
  daily_request_limit: number;
  daily_token_limit: number;
  per_task_token_limit: number;
  worker_batch_size: number;
  last_worker_at: string | null;
  last_worker_error: string | null;
  updated_at: string;
};

type SettingsRow = Omit<
  HqSettings,
  "daily_token_limit" | "updated_at" | "last_worker_at"
> & {
  daily_token_limit: string | number;
  updated_at: Date | string;
  last_worker_at: Date | string | null;
};

const iso = (value: Date | string | null) =>
  value ? new Date(value).toISOString() : null;

export async function readSettings(): Promise<HqSettings> {
  const { rows } = await getPool().query<SettingsRow>(
    `select workforce_status, emergency_stop, ai_enabled, provider_primary,
            provider_secondary, model_primary, model_secondary,
            daily_request_limit, daily_token_limit, per_task_token_limit,
            worker_batch_size, last_worker_at, last_worker_error, updated_at
       from hq.settings where id = true`,
  );
  const row = rows[0];
  if (!row) throw new Error("HQ settings are not initialized.");
  return {
    ...row,
    daily_token_limit: Number(row.daily_token_limit),
    last_worker_at: iso(row.last_worker_at),
    updated_at: iso(row.updated_at) as string,
  };
}

export type SettingsPatch = Partial<
  Pick<
    HqSettings,
    | "workforce_status"
    | "emergency_stop"
    | "ai_enabled"
    | "provider_primary"
    | "provider_secondary"
    | "model_primary"
    | "model_secondary"
    | "daily_request_limit"
    | "daily_token_limit"
    | "per_task_token_limit"
    | "worker_batch_size"
  >
>;

function integer(value: unknown, name: string, min: number, max: number) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max)
    throw new HqPolicyError(`Enter a valid ${name}.`, 400, "invalid_settings");
  return value;
}

export async function writeSettings(
  input: SettingsPatch,
  actor: string,
): Promise<HqSettings> {
  const current = await readSettings();
  const next = { ...current, ...input } as HqSettings;

  if (input.provider_primary !== undefined)
    assertFreeProvider(input.provider_primary);
  if (input.provider_secondary)
    assertFreeProvider(input.provider_secondary);
  if (input.model_primary !== undefined)
    assertFreeModel(next.provider_primary, input.model_primary);
  if (input.model_secondary && next.provider_secondary)
    assertFreeModel(next.provider_secondary, input.model_secondary);

  // A new model must be known to the provider before it can be activated, so a
  // retired or misspelled identifier cannot be saved from the UI or the API.
  const primaryChanged =
    (input.model_primary !== undefined && input.model_primary !== current.model_primary) ||
    (input.provider_primary !== undefined &&
      input.provider_primary !== current.provider_primary);
  if (primaryChanged && next.model_primary)
    await assertActivatableModel(next.provider_primary, next.model_primary);

  const secondaryChanged =
    (input.model_secondary !== undefined &&
      input.model_secondary !== current.model_secondary) ||
    (input.provider_secondary !== undefined &&
      input.provider_secondary !== current.provider_secondary);
  if (secondaryChanged && next.model_secondary && next.provider_secondary)
    await assertActivatableModel(next.provider_secondary, next.model_secondary);

  if (next.provider_secondary === next.provider_primary && next.model_secondary)
    throw new HqPolicyError(
      "Configure the secondary provider on a different provider, or leave it blank.",
      400,
      "invalid_settings",
    );

  if (input.daily_request_limit !== undefined)
    integer(input.daily_request_limit, "daily request limit", 0, 10000);
  if (input.daily_token_limit !== undefined)
    integer(input.daily_token_limit, "daily token limit", 0, 1_000_000_000);
  if (input.per_task_token_limit !== undefined)
    integer(input.per_task_token_limit, "per-task token limit", 512, 32000);
  if (input.worker_batch_size !== undefined)
    integer(input.worker_batch_size, "worker batch size", 1, 10);

  const { rows } = await getPool().query<SettingsRow>(
    `update hq.settings set
       workforce_status = $1, emergency_stop = $2, ai_enabled = $3,
       provider_primary = $4, provider_secondary = $5,
       model_primary = $6, model_secondary = $7,
       daily_request_limit = $8, daily_token_limit = $9,
       per_task_token_limit = $10, worker_batch_size = $11, updated_at = now()
     where id = true
     returning workforce_status, emergency_stop, ai_enabled, provider_primary,
               provider_secondary, model_primary, model_secondary,
               daily_request_limit, daily_token_limit, per_task_token_limit,
               worker_batch_size, last_worker_at, last_worker_error, updated_at`,
    [
      next.workforce_status,
      next.emergency_stop,
      next.ai_enabled,
      next.provider_primary,
      next.provider_secondary,
      next.model_primary,
      next.model_secondary,
      next.daily_request_limit,
      next.daily_token_limit,
      next.per_task_token_limit,
      next.worker_batch_size,
    ],
  );
  await getPool().query(
    "insert into hq.audit_logs(actor,action,target,detail) values ($1,'hq.settings.update','hq.settings',$2)",
    [actor, JSON.stringify(input)],
  );
  const row = rows[0];
  return {
    ...row,
    daily_token_limit: Number(row.daily_token_limit),
    last_worker_at: iso(row.last_worker_at),
    updated_at: iso(row.updated_at) as string,
  };
}

