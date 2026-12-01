/**
 * Isolated fixture mode.
 *
 * CI and disposable localhost acceptance suites run without a live mail
 * provider. They opt in explicitly with ZENVIO_ISOLATED_FIXTURES=true, and the
 * mode only activates when both the database and the application URL are
 * loopback. A production deployment (non-loopback origin or database) can
 * never enable it, even if the variable is set by mistake.
 *
 * What it changes:
 * - public sign-up is allowed while account email delivery is not configured;
 * - verification emails are acknowledged without contacting a provider;
 * - sign-in does not require verification for these throwaway accounts.
 *
 * It never changes Stripe behavior, entitlement enforcement or billing gates.
 */
export type FixtureEnv = Record<string, string | undefined>;

const LOOPBACK = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "0:0:0:0:0:0:0:1"]);

function loopback(value: string | undefined) {
  try {
    return LOOPBACK.has(new URL(String(value || "")).hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function fixtureMode(env: FixtureEnv = process.env): boolean {
  if (String(env.ZENVIO_ISOLATED_FIXTURES || "").toLowerCase() !== "true") return false;
  return (
    loopback(env.DATABASE_URL) &&
    loopback(env.BETTER_AUTH_URL || env.NEXT_PUBLIC_APP_URL)
  );
}

/** Isolated accounts do not need email verification to sign in. */
export function fixtureAuthBypass(env: FixtureEnv = process.env): boolean {
  return fixtureMode(env);
}

/** Verification mail is acknowledged locally instead of calling a provider. */
export function fixtureMailStub(env: FixtureEnv = process.env): boolean {
  return fixtureMode(env);
}
