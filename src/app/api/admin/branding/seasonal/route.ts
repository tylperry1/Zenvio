import { NextRequest } from "next/server";
import sharp from "sharp";
import { adminSession } from "@/lib/admin";
import { ApiError, body, failure, integer, sameOrigin, string } from "@/lib/server";
import { ORIGINAL_ASSETS, SAFE_SLUG, brandAssets } from "@/lib/branding/assets";
import {
  BUILTIN_THEMES,
  nextChange,
  resolveBranding,
  upcomingThemes,
  validClock,
  validMonthDay,
  validScheduleRule,
  validTimezone,
  windowLabel,
  type BrandMode,
  type ScheduleRule,
  type SeasonalTheme,
} from "@/lib/branding/engine";
import {
  brandingHistory,
  deleteCustomTheme,
  loadBranding,
  saveConfig,
  saveThemeAsset,
  upsertTheme,
} from "@/lib/branding/store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MODES: BrandMode[] = ["scheduled", "manual", "off"];
const HEX = /^#[0-9a-f]{6}$/i;

async function snapshot() {
  const { state, source } = await loadBranding();
  const resolution = resolveBranding(state, new Date());
  const active = resolution.theme?.slug ?? null;
  let next = null as ReturnType<typeof nextChange>;
  let upcoming: ReturnType<typeof upcomingThemes> = [];
  try {
    next = nextChange(state);
    upcoming = upcomingThemes(state, new Date(), 4);
  } catch {
    next = null;
  }
  return {
    config: {
      mode: state.mode,
      manualTheme: state.manualTheme,
      manualExpiresAt: state.manualExpiresAt,
      timezone: state.timezone,
      updatedAt: state.updatedAt,
    },
    active,
    activeLabel: resolution.theme?.label ?? "Default Zenvio",
    activeReason: resolution.reason,
    activeDescription: resolution.theme?.description ?? "The original Zenvio logo.",
    conflicts: resolution.candidates.slice(1),
    conflictNote: resolution.conflict,
    next,
    upcoming,
    source,
    themes: state.themes.map((theme) => ({
      ...theme,
      assets: brandAssets(theme),
      window: windowLabel(theme),
      activeNow: theme.slug === active,
    })),
    defaultAssets: ORIGINAL_ASSETS,
    builtinSlugs: BUILTIN_THEMES.map((theme) => theme.slug),
    history: await brandingHistory(60),
  };
}

export async function GET() {
  try {
    await adminSession();
    return Response.json(await snapshot(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return failure(error);
  }
}

function expiry(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = new Date(String(value));
  if (Number.isNaN(parsed.valueOf())) throw new ApiError("That override end date is not valid.");
  return parsed.toISOString();
}

export async function PATCH(request: NextRequest) {
  try {
    sameOrigin(request);
    const { token } = await adminSession();
    const input = await body(request);
    const { state } = await loadBranding();

    const mode = String(input.mode ?? "") as BrandMode;
    if (!MODES.includes(mode)) throw new ApiError("Choose automatic, manual or default branding.");

    const timezone = input.timezone ? string(input.timezone, "timezone", 64) : state.timezone;
    if (!validTimezone(timezone)) throw new ApiError("That time zone is not recognized.");

    let manualTheme: string | null = null;
    if (mode === "manual") {
      manualTheme = String(input.manualTheme ?? "");
      const theme = state.themes.find((entry) => entry.slug === manualTheme);
      if (!theme) throw new ApiError("Choose a theme to display.");
      if (!theme.enabled) throw new ApiError("That theme is disabled.");
    }

    await saveConfig(
      {
        mode,
        manualTheme,
        manualExpiresAt: mode === "manual" ? expiry(input.manualExpiresAt) : null,
        timezone,
      },
      token,
      { mode: state.mode, manualTheme: state.manualTheme },
    );
    return Response.json(await snapshot(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return failure(error);
  }
}

function scheduleValue(value: unknown, field: string): string | null {
  if (value === null || value === undefined || value === "") return null;
  const text = String(value).trim();
  if (!validMonthDay(text)) throw new ApiError(`${field} must use MM-DD.`);
  return text;
}

function ruleValue(value: unknown, field: string): ScheduleRule | null {
  if (value === null || value === undefined || value === "") return null;
  const text = String(value);
  if (!validScheduleRule(text)) throw new ApiError(`${field} is not a supported calendar rule.`);
  return text;
}

function clockValue(value: unknown, field: string): string | null {
  if (value === null || value === undefined || value === "") return null;
  const text = String(value);
  if (!validClock(text)) throw new ApiError(`${field} must use 24-hour HH:MM.`);
  return text;
}

function oneOff(value: unknown, field: string): string | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = new Date(String(value));
  if (Number.isNaN(parsed.valueOf())) throw new ApiError(`${field} is not a valid date.`);
  return parsed.toISOString();
}

export async function PUT(request: NextRequest) {
  try {
    sameOrigin(request);
    const { token } = await adminSession();
    const input = await body(request);
    const slug = string(input.slug, "theme", 40).toLowerCase();
    const { state } = await loadBranding();
    const existing = state.themes.find((theme) => theme.slug === slug);

    if (!existing && (!SAFE_SLUG.test(slug) || BUILTIN_THEMES.some((theme) => theme.slug === slug))) {
      throw new ApiError("Choose a unique lowercase slug for the new theme.");
    }
    if (existing && existing.kind === "builtin" && input.label !== undefined) {
      // Built-in labels are product copy; keep them stable.
      if (String(input.label).trim() && String(input.label).trim() !== existing.label) {
        throw new ApiError("Built-in theme names are fixed; duplicate the theme as a custom one to rename it.");
      }
    }

    const priority = input.priority === undefined ? existing?.priority ?? 50 : integer(input.priority, "priority", 0, 100);
    const accent = input.accent ? String(input.accent) : existing?.accent ?? "#365cff";
    if (!HEX.test(accent)) throw new ApiError("Accent must be a six-digit hex colour.");

    const theme = {
      slug,
      label: input.label ? string(input.label, "name", 60) : existing?.label ?? slug,
      description:
        input.description === undefined
          ? existing?.description ?? ""
          : string(input.description, "description", 240, 0),
      enabled: input.enabled === undefined ? existing?.enabled ?? true : Boolean(input.enabled),
      priority,
      accent,
      startsOn:
        input.startsOn === undefined ? existing?.startsOn ?? null : scheduleValue(input.startsOn, "Start date"),
      endsOn: input.endsOn === undefined ? existing?.endsOn ?? null : scheduleValue(input.endsOn, "End date"),
      startTime: input.startTime === undefined ? existing?.startTime ?? null : clockValue(input.startTime, "Start time"),
      endTime: input.endTime === undefined ? existing?.endTime ?? null : clockValue(input.endTime, "End time"),
      startsOnRule:
        input.startsOnRule === undefined
          ? existing?.startsOnRule ?? null
          : ruleValue(input.startsOnRule, "Start rule"),
      endsOnRule:
        input.endsOnRule === undefined ? existing?.endsOnRule ?? null : ruleValue(input.endsOnRule, "End rule"),
      startsAt: input.startsAt === undefined ? existing?.startsAt ?? null : oneOff(input.startsAt, "One-off start"),
      endsAt: input.endsAt === undefined ? existing?.endsAt ?? null : oneOff(input.endsAt, "One-off end"),
    };

    if (!theme.startsAt && !theme.endsAt) {
      const hasStart = Boolean(theme.startsOn || theme.startsOnRule);
      const hasEnd = Boolean(theme.endsOn || theme.endsOnRule);
      if (hasStart !== hasEnd) throw new ApiError("Give the theme both a start and an end, or a one-off window.");
    }

    await upsertTheme(theme, token);
    return Response.json(await snapshot(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return failure(error);
  }
}

const MAX_ASSET_BYTES = 900_000;
const DATA_URL = /^data:image\/(png|webp);base64,([a-z0-9+/=]+)$/i;

async function storeUpload(
  slug: string,
  kind: "icon_overlay" | "wordmark_overlay",
  dataUrl: string,
  actorId: string | null,
) {
  const match = DATA_URL.exec(dataUrl);
  if (!match) throw new ApiError("Upload a PNG or WebP image.");
  const raw = Buffer.from(match[2], "base64");
  if (raw.length === 0) throw new ApiError("That file is empty.");
  if (raw.length > MAX_ASSET_BYTES) throw new ApiError("Keep overlays under 900 KB.");

  let png: Buffer;
  let width = 0;
  let height = 0;
  try {
    const image = sharp(raw, { limitInputPixels: 16_777_216 });
    const meta = await image.metadata();
    if (!meta.width || !meta.height) throw new Error("no dimensions");
    if (meta.width > 2048 || meta.height > 2048) throw new ApiError("Keep overlays within 2048px.");
    if (meta.width < 96 || meta.height < 96) throw new ApiError("That image is too small to read.");
    width = meta.width;
    height = meta.height;
    // Re-encode from pixels: strips EXIF, trailing payloads and any embedded
    // scriptable content, and guarantees the stored bytes are a plain PNG.
    png = await image.png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer();
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError("That image could not be read. Use a PNG or WebP file.");
  }
  await saveThemeAsset({ slug, kind, contentType: "image/png", width, height, data: png }, actorId);
}

export async function POST(request: NextRequest) {
  try {
    sameOrigin(request);
    const { token } = await adminSession();
    const input = await body(request);
    const action = String(input.action ?? "");

    if (action === "preview") {
      const slug = String(input.theme ?? "");
      const { state } = await loadBranding();
      const theme = slug ? state.themes.find((entry) => entry.slug === slug) ?? null : null;
      if (slug && !theme) throw new ApiError("Unknown theme.");
      return Response.json(
        { theme: theme?.slug ?? null, label: theme?.label ?? "Default Zenvio", assets: brandAssets(theme) },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    if (action === "restore") {
      const { state } = await loadBranding();
      await saveConfig(
        { mode: "off", manualTheme: null, manualExpiresAt: null, timezone: state.timezone },
        token,
        { mode: state.mode, manualTheme: state.manualTheme },
      );
      return Response.json(await snapshot(), { headers: { "Cache-Control": "no-store" } });
    }

    if (action === "automatic") {
      const { state } = await loadBranding();
      await saveConfig(
        { mode: "scheduled", manualTheme: null, manualExpiresAt: null, timezone: state.timezone },
        token,
        { mode: state.mode, manualTheme: state.manualTheme },
      );
      return Response.json(await snapshot(), { headers: { "Cache-Control": "no-store" } });
    }

    if (action === "upload") {
      const slug = string(input.slug, "theme", 40);
      const kind = String(input.kind ?? "");
      if (kind !== "icon_overlay" && kind !== "wordmark_overlay") {
        throw new ApiError("Choose an icon or wordmark overlay.");
      }
      const { state } = await loadBranding();
      const theme = state.themes.find((entry) => entry.slug === slug);
      if (!theme) throw new ApiError("Unknown theme.");
      if (theme.kind !== "custom") {
        throw new ApiError("Built-in artwork ships with the release. Create a custom theme to upload an overlay.");
      }
      await storeUpload(slug, kind, String(input.dataUrl ?? ""), token);
      return Response.json(await snapshot(), { headers: { "Cache-Control": "no-store" } });
    }

    if (action === "delete-theme") {
      const slug = string(input.slug, "theme", 40);
      await deleteCustomTheme(slug, token);
      return Response.json(await snapshot(), { headers: { "Cache-Control": "no-store" } });
    }

    throw new ApiError("Unknown action.");
  } catch (error) {
    return failure(error);
  }
}
