import { launchControls, publicRegistrationOpen } from "@/lib/launch-controls";
import { mailReady } from "@/lib/mail";
import { fixtureMailStub } from "@/lib/fixture-mode";
import { NextRequest } from "next/server";
import { allowAuthAttempt } from "@/lib/auth-rate-limit";
import { adminAccess } from "@/lib/admin";
import { getAuth } from "@/lib/auth";
import { ApiError, body, email, failure, sameOrigin, string, password, configuration } from "@/lib/server";
export const dynamic = "force-dynamic";
export async function POST(request: NextRequest) {
    try {
        sameOrigin(request);
        configuration();
        const input = await body(request), auth = await getAuth();
        if (["sign-up", "sign-in", "recover", "verify-resend"].includes(String(input.action)) && !await allowAuthAttempt(String(input.action), email(input.email)))
            throw new ApiError("Too many attempts. Please wait a minute and try again.", 429);
        const common = { headers: request.headers, asResponse: true as const };
        let response: Response;
        if (input.action === "sign-out")
            response = await auth.api.signOut(common);
        else if (input.action === "recover") {
            if (!await mailReady())
                throw new ApiError("We can’t send a password reset email right now. Please contact support.", 503);
            response = await auth.api.requestPasswordReset({ ...common, body: { email: email(input.email), redirectTo: `${request.nextUrl.origin}/reset-password` } });
        }
        else if (input.action === "reset") {
            response = await auth.api.resetPassword({ ...common, body: { newPassword: password(input.password), token: string(input.token, "reset token", 8192) } });
        }
        else if (input.action === "verify-resend") {
            // Anti-enumeration: the same answer whether or not the address exists.
            if (!await mailReady())
                throw new ApiError("We can’t send verification email right now. Please contact support.", 503);
            const address = email(input.email);
            try {
                await auth.api.sendVerificationEmail({ headers: request.headers, body: { email: address, callbackURL: `${request.nextUrl.origin}/app` } });
            }
            catch {
                // Already-verified, unknown or provider-rejected addresses all
                // get the same response. The owner-visible provider log still
                // records real delivery failures.
            }
            return Response.json({ message: "If that account still needs verification, a new link is on its way.", needsVerification: true }, { headers: { "Cache-Control": "no-store" } });
        }
        else if (input.action === "sign-up" || input.action === "sign-in") {
            const address = email(input.email);
            if (input.action === "sign-up") {
                // Affirmative acceptance is required and recorded below; a
                // misleading or missing checkbox must never create an account.
                if (input.acceptTerms !== true)
                    throw new ApiError("Agree to the Terms of Service and Privacy Policy to create an account.", 400);
                const controls=await launchControls();if(!publicRegistrationOpen(controls))throw new ApiError("New public signups aren’t open right now. Existing members can still sign in; invited users should use their invitation link.",403);
                if (address === (process.env.MASTER_ADMIN_EMAIL || "").trim().toLowerCase())
                    throw new ApiError("Use your private owner setup link to create this account.", 403);
                // Verification is required whenever email delivery is ready, so a
                // new account must never be created without a way to verify it.
                // Isolated loopback fixtures explicitly opt out of provider mail.
                if (!await mailReady() && !fixtureMailStub())
                    throw new ApiError("We can’t send verification email right now, so new workspaces can’t be created yet. Please try again shortly or contact support.", 503);
                try {
                    response = await auth.api.signUpEmail({ ...common, body: { email: address, password: password(input.password), name: string(input.name, "name", 100, 2) } });
                }
                catch {
                    throw new ApiError("We couldn’t finish setting up your account. Try again in a moment, or use “Resend verification email” if your account already exists.", 503);
                }
            }
            else
                response = await auth.api.signInEmail({ ...common, body: { email: address, password: password(input.password, 1) } });
        }
        else
            throw new ApiError("Invalid action.");
        const data = await response.json().catch(() => ({}));
        const resultHeaders = new Headers({ "Cache-Control": "no-store" });
        for (const cookie of response.headers.getSetCookie())
            resultHeaders.append("Set-Cookie", cookie);
        if (!response.ok) {
            // Never forward Better Auth / provider prose to the browser.
            const status = response.status;
            if (data.code === "EMAIL_NOT_VERIFIED")
                return Response.json({ error: "Verify your email before signing in. Open the link we emailed you, or request a new one below.", needsVerification: true }, { status, headers: resultHeaders });
            const error =
                status === 401 || status === 403
                    ? "Email or password is incorrect."
                    : status === 429
                      ? "Too many attempts. Please wait a minute and try again."
                      : status === 400
                        ? "Check your details and try again."
                        : "Unable to complete this request.";
            return Response.json({ error }, { status, headers: resultHeaders });
        }
        if (input.action === "sign-up" && data.user?.id) {
            const { recordLegalAcceptance } = await import("@/lib/legal/acceptance");
            await recordLegalAcceptance(String(data.user.id), "signup");
        }
        if (input.action === "sign-up" && data.user?.id && input.referralCode) {
            const { tryRedeemReferralOnSignup } = await import("@/lib/referrals");
            await tryRedeemReferralOnSignup(String(data.user.id), input.referralCode);
        }
        if (input.action === "recover")
            return Response.json({ message: "If an account exists, a password reset email is on its way." }, { headers: resultHeaders });
        if (input.action === "reset")
            return Response.json({ message: "Password updated. You can now sign in." }, { headers: resultHeaders });
        if (input.action === "sign-up" && !data.token)
            return Response.json({ message: "Check your email to confirm your account, then sign in." }, { headers: resultHeaders });
        const access = data.user ? await adminAccess(data.user.id) : null;
        return Response.json({ ok: true, redirectTo: access ? "/admin" : "/app" }, { headers: resultHeaders });
    }
    catch (error) {
        return failure(error);
    }
}
