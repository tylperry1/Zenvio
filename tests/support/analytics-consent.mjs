/**
 * The analytics notice is a fixed role=dialog panel. Seed a declined choice in
 * a browser context so it never covers the surface a fixture is measuring,
 * without changing what the page renders.
 */
export const declinedAnalyticsChoice = () => {
  try {
    localStorage.setItem("zenvio_analytics_consent", "denied");
    localStorage.setItem("zenvio_analytics_optout", "1");
  } catch {
    // Storage can be blocked; the notice then stays and the test fails loudly.
  }
};

export async function declineAnalytics(context) {
  await context.addInitScript(declinedAnalyticsChoice);
}
