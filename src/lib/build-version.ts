/**
 * Identifies the deploy currently serving the request. The root layout stamps
 * it on <html> and /api/version reports it, so an installed app that has been
 * alive across a deploy can notice the difference and refresh itself.
 */
export function buildId(): string {
  return (
    process.env.VERCEL_GIT_COMMIT_SHA ||
    process.env.VERCEL_DEPLOYMENT_ID ||
    process.env.NEXT_BUILD_ID ||
    "dev"
  );
}
