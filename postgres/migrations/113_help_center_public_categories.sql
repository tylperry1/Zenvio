begin;
-- Public Help Center shelves.
--
-- 112 upserts the twelve categories by slug, but on conflict it only rewrites
-- the presentation fields. Categories that already existed for the internal
-- knowledge board therefore kept their `internal` audience while their articles
-- were published to customers, and every public surface that gates on the
-- category audience (the catalog, category pages, search and the Operations
-- Director) treated those shelves as internal-only.
--
-- The articles themselves are already gated by their own audience, so aligning
-- the shelves cannot publish anything that was not explicitly published.
update private.support_kb_categories
   set audience = 'customer',
       updated_at = now()
 where slug in (
   'getting-started',
   'account-profile',
   'scheduling-availability',
   'booking-pages',
   'smart-cards',
   'contacts-crm',
   'notifications-messaging',
   'billing-subscriptions',
   'teams-collaboration',
   'integrations',
   'privacy-security',
   'troubleshooting'
 )
   and audience <> 'customer';
commit;
