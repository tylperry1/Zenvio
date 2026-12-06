-- Paid-access grace period for failed renewals.
--
-- A `past_due` subscription keeps its mapped plan until the first failed-payment
-- deadline. The deadline is anchored on the first `past_due` transition and is
-- never pushed forward by a later retry webhook. Terminal states stay Free.
BEGIN;

ALTER TABLE private.subscriptions
  ADD COLUMN IF NOT EXISTS past_due_since timestamptz,
  ADD COLUMN IF NOT EXISTS grace_period_ends_at timestamptz;

COMMENT ON COLUMN private.subscriptions.past_due_since IS
  'First time Stripe reported this subscription as past_due; reset when payment recovers or a terminal state is reached.';
COMMENT ON COLUMN private.subscriptions.grace_period_ends_at IS
  'End of paid access while past_due. Anchored once per failed-payment episode.';

-- Existing past-due rows need a bounded deadline rather than indefinite access.
UPDATE private.subscriptions
   SET past_due_since = COALESCE(past_due_since, updated_at, now()),
       grace_period_ends_at = COALESCE(
         grace_period_ends_at,
         COALESCE(past_due_since, updated_at, now()) + interval '7 days'
       )
 WHERE status = 'past_due';

CREATE INDEX IF NOT EXISTS subscriptions_past_due_grace_idx
  ON private.subscriptions (grace_period_ends_at)
  WHERE status = 'past_due';

-- Team roots must include a team workspace that is inside its failed-payment
-- grace window, otherwise members would lose the shared pool immediately while
-- the billing owner still has access.
CREATE OR REPLACE FUNCTION private.team_entitlement_roots(target uuid)
RETURNS TABLE(owner_id uuid, seats integer, catalog_version text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH roots AS (
 SELECT target id UNION SELECT o.owner_id FROM private.memberships m
 JOIN private.organizations o ON o.id=m.organization_id WHERE m.user_id=target AND m.active
 )
 SELECT r.id,
   CASE WHEN p.user_id IS NOT NULL THEN 2147483647 ELSE greatest(3,coalesce(s.seats,3)) END,
   s.catalog_version
 FROM roots r LEFT JOIN private.subscriptions s ON s.user_id=r.id
 LEFT JOIN private.entitlement_overrides v ON v.user_id=r.id AND v.expires_at>now()
 LEFT JOIN private.platform_roles p ON p.user_id=r.id AND p.enabled
 LEFT JOIN private.staff_members employee ON employee.user_id=r.id AND employee.enabled
 WHERE p.user_id IS NOT NULL OR employee.workspace_plan IN ('team','teams') OR v.plan IN ('teams','team')
 OR (
   v.plan IS NULL
   AND s.plan IN ('teams','team')
   AND (
     s.status IN ('active','trialing')
     OR (s.status = 'past_due' AND s.grace_period_ends_at > now())
   )
   AND s.seats >= 3
 )
 OR (
   v.plan IS NULL
   AND s.plan = 'business'
   AND (
     s.status IN ('active','trialing')
     OR (s.status = 'past_due' AND s.grace_period_ends_at > now())
   )
   AND s.seats >= 3
   AND (s.catalog_version = '2026-11-v4' OR s.catalog_version LIKE '2026-11-v4%')
 );
$$;

CREATE OR REPLACE FUNCTION private.effective_plan(target uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(
 (SELECT 'team' FROM private.platform_roles WHERE user_id=target AND enabled),
 (SELECT workspace_plan FROM private.staff_members WHERE user_id=target AND enabled AND workspace_plan IS NOT NULL),
 (SELECT plan FROM private.entitlement_overrides WHERE user_id=target AND expires_at>now()),
 CASE
   WHEN EXISTS(
     SELECT 1 FROM private.team_entitlement_roots(target) r
     JOIN private.platform_roles p ON p.user_id=r.owner_id AND p.enabled
   ) THEN 'team'
   WHEN EXISTS(
     SELECT 1 FROM private.team_entitlement_roots(target) r
     JOIN private.subscriptions s ON s.user_id=r.owner_id
     WHERE s.plan='team'
       AND (
         s.status IN ('active','trialing')
         OR (s.status = 'past_due' AND s.grace_period_ends_at > now())
       )
   ) THEN 'team'
   WHEN EXISTS(
     SELECT 1 FROM private.team_entitlement_roots(target) r
     JOIN private.subscriptions s ON s.user_id=r.owner_id
     WHERE s.plan='business'
       AND (
         s.status IN ('active','trialing')
         OR (s.status = 'past_due' AND s.grace_period_ends_at > now())
       )
       AND (s.catalog_version='2026-11-v4' OR s.catalog_version LIKE '2026-11-v4%')
   ) THEN 'business'
   WHEN EXISTS(SELECT 1 FROM private.team_entitlement_roots(target)) THEN 'teams'
 END,
 (
   SELECT plan FROM private.subscriptions
   WHERE user_id=target
     AND (
       status IN ('active','trialing')
       OR (status = 'past_due' AND grace_period_ends_at > now())
     )
     AND (plan NOT IN ('teams','team') OR seats>=3)
 ), 'free');
$$;

REVOKE ALL ON FUNCTION private.team_entitlement_roots(uuid), private.effective_plan(uuid)
  FROM public, anon, authenticated;

COMMIT;
