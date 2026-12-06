import { APIError } from "better-auth/api";
import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { getPool } from "./db";
import { sendAccountMail, mailReady } from "./mail";
import { fixtureAuthBypass, fixtureMailStub } from "./fixture-mode";

/**
 * One authoritative readiness check.
 *
 * `mailReady()` resolves the encrypted Integration Vault first and the process
 * environment second. Enforcement (`requireEmailVerification`) and delivery use
 * the same call, so a vault-only Resend configuration can never send a
 * verification email while sign-in stays unverified.
 *
 * The instance is built once per process after readiness resolves. Call
 * `resetAuth()` when provider credentials are saved so the next request picks
 * up the new state without a redeploy.
 */
let auth: Promise<ReturnType<typeof createAuth>> | undefined;

export function resetAuth() {
  auth = undefined;
}

/**
 * Readiness for callers that only need a yes/no answer. It delegates to the
 * same vault-first resolution used for enforcement and delivery, so there is
 * no environment-only path left in the codebase.
 */
export async function mailConfigured() {
  return mailReady();
}

function createAuth(emailVerificationRequired: boolean) {
  return betterAuth({
    appName: "Zenvio",
    databaseHooks:{
      // Platform analytics: count a completed registration once the account exists.
      // Best-effort only; the recorder never throws.
      user:{create:{after:async(value)=>{
        const {recordServerEvent}=await import("./analytics/ingest");
        await recordServerEvent({name:"registration_completed",userId:value.id,properties:{plan:"free"}});
      }}},
      session:{create:{before:async(value)=>{
      const account=(await getPool().query('SELECT deactivated_at FROM public."user" WHERE id=$1 FOR SHARE',[value.userId])).rows[0];
      if(account?.deactivated_at)throw new APIError("FORBIDDEN",{message:"This account is deactivated. Contact support."});
      return {data:value};
    }}}},
    database: getPool(),
    secret: process.env.BETTER_AUTH_SECRET,
    baseURL:
      process.env.BETTER_AUTH_URL ||
      process.env.NEXT_PUBLIC_APP_URL ||
      "http://localhost:3000",
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      requireEmailVerification: emailVerificationRequired,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) =>
        sendAccountMail(user.email, "Reset your Zenvio password", url),
    },
    emailVerification: {
      sendOnSignUp: true,
      // A verification link is valid for 24 hours. Better Auth consumes the
      // token on first use, so a link cannot be replayed.
      expiresIn: 60 * 60 * 24,
      autoSignInAfterVerification: false,
      sendVerificationEmail: async ({ user, url }) => {
        // Isolated CI/localhost fixtures have no provider; they acknowledge the
        // message locally. The loopback guard in fixture-mode prevents this in
        // any real deployment.
        if (fixtureMailStub()) return;
        // Never pretend a verification message went out. If the provider is
        // not ready this throws, and the signup request reports the failure
        // instead of leaving an unverified account able to sign in.
        if (!(await mailReady()))
          throw new Error("Email delivery is not configured.");
        await sendAccountMail(user.email, "Verify your Zenvio email", url);
      },
    },
    advanced: { database: { generateId: "uuid" } },
    session: {
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
      cookieCache: { enabled: false },
    },
    rateLimit: { enabled: true, storage: "database", window: 60, max: 20 },
    plugins: [nextCookies()],
  });
}

export function getAuth() {
  return (auth ??= (async () =>
    createAuth((await mailReady()) && !fixtureAuthBypass()))());
}
