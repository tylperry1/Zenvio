/**
 * Integration fixture helpers.
 *
 * Disposable localhost suites create throwaway accounts. Paid surfaces are
 * still enforced on the server, so a suite that exercises one gives the
 * account a real active subscription row — the same state Stripe writes after
 * checkout — instead of bypassing the gate or flipping the usage `exempt` flag.
 */

const CATALOG_VERSION = "2026-11-v4";

/** Put a fixture account on a paid plan with the catalog's own allowances. */
export async function grantFixturePlan(
  db,
  email,
  { plan = "professional", seats = 1, envelopeAllowance = 20 } = {},
) {
  const user = (
    await db.query('SELECT id FROM public."user" WHERE lower(email)=lower($1)', [email])
  ).rows[0];
  if (!user) throw new Error(`Fixture account not found: ${email}`);
  await db.query(
    `INSERT INTO private.subscriptions
       (user_id,plan,status,catalog_version,seats,envelope_allowance)
     VALUES($1,$2,'active',$3,$4,$5)
     ON CONFLICT(user_id) DO UPDATE
       SET plan=$2,status='active',catalog_version=$3,seats=$4,envelope_allowance=$5`,
    [user.id, plan, CATALOG_VERSION, seats, envelopeAllowance],
  );
  return user.id;
}
