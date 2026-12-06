import { getPool } from "@/lib/db";
import { change, daySeries, type DateRange } from "./range";
import type {
  AcquisitionReport,
  BreakdownRow,
  CustomerReport,
  FunnelReport,
  HealthReport,
  LinksReport,
  LiveEvent,
  LiveReport,
  Metric,
  OverviewReport,
  ProductReport,
  RevenueReport,
  TrendPoint,
  WebsiteReport,
} from "./types";
import { eventCatalog } from "./schema";

type Db = ReturnType<typeof getPool>;

const notTracked = (definition: string): Metric => ({ value: null, change: null, definition });

function metric(value: number | null, previous: number | null, definition: string): Metric {
  return { value, change: value === null ? null : change(value, previous ?? 0), definition };
}

const VISITOR_EVENT = "page_view";

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------

type Snapshot = {
  visitors: number;
  sessions: number;
  page_views: number;
  signups: number;
  verified: number;
  active_businesses: number;
  active_users: number;
  published_pages: number;
  appointments: number;
  completed: number;
  paying: number;
  mrr: number;
};

/**
 * Platform-wide totals for one window.
 *
 * Business totals come from the source-of-truth tables (users, bookings,
 * subscriptions), traffic from the analytics rollups. Nothing here is estimated:
 * a null means the platform has not recorded that fact.
 */
async function snapshot(from: string, to: string, db: Db): Promise<Snapshot> {
  const { rows } = await db.query<Snapshot>(
    `select
       (select count(distinct visitor_id)::int from private.analytics_visitor_days
         where day between $1::date and $2::date and event_name=$3 and dimension='total') visitors,
       (select count(*)::int from private.analytics_session_days where day between $1::date and $2::date) sessions,
       (select coalesce(sum(events),0)::int from private.analytics_daily
         where event_name=$3 and dimension='total' and value='' and not is_bot and day between $1::date and $2::date) page_views,
       (select count(*)::int from public."user"
         where "createdAt" >= $1::date and "createdAt" < ($2::date + 1)) signups,
       (select count(*)::int from public."user"
         where "emailVerified" and "createdAt" >= $1::date and "createdAt" < ($2::date + 1)) verified,
       (select count(distinct user_id)::int from public.bookings
         where starts_at >= $1::date and starts_at < ($2::date + 1)) active_businesses,
       (select count(distinct "userId")::int from public.session
         where "updatedAt" >= $1::date and "updatedAt" < ($2::date + 1)) active_users,
       (select count(distinct user_id)::int from public.event_types where active) published_pages,
       (select count(*)::int from public.bookings
         where created_at >= $1::date and created_at < ($2::date + 1)) appointments,
       (select count(*)::int from public.bookings
         where status='confirmed' and ends_at >= $1::date and ends_at < ($2::date + 1) and ends_at <= now()) completed,
       (select count(*)::int from private.subscriptions
         where subscription_id is not null and status in ('active','trialing','past_due')) paying,
       (select coalesce(sum(coalesce(monthly_amount_cents,0)),0)::int from private.subscriptions
         where subscription_id is not null and status in ('active','trialing','past_due')) mrr`,
    [from, to, VISITOR_EVENT],
  );
  return rows[0];
}

export async function overviewReport(range: DateRange, db: Db = getPool()): Promise<OverviewReport> {
  const [current, previous, trend] = await Promise.all([
    snapshot(range.from, range.to, db),
    snapshot(range.previous.from, range.previous.to, db),
    db.query<TrendPoint>(
      `select d::date::text as day,
         coalesce((select sum(visitors) from private.analytics_daily where day=d::date and event_name=$3 and dimension='total'),0)::int as visitors,
         coalesce((select sum(events) from private.analytics_daily where day=d::date and event_name=$3 and dimension='total' and not is_bot),0)::int as "pageViews",
         (select count(*)::int from public."user" where "createdAt"::date=d::date) as signups,
         (select count(*)::int from public.bookings where created_at::date=d::date) as appointments
       from generate_series($1::date,$2::date,interval '1 day') d`,
      [range.from, range.to, VISITOR_EVENT],
    ),
  ]);
  return {
    range: {
      from: range.from,
      to: range.to,
      days: range.days,
      previousFrom: range.previous.from,
      previousTo: range.previous.to,
      preset: range.preset,
    },
    metrics: {
      visitors: metric(current.visitors, previous.visitors, "Distinct anonymous visitors who loaded a tracked page (one per day, bots excluded)."),
      sessions: metric(current.sessions, previous.sessions, "Distinct browser sessions active on a tracked page."),
      pageViews: metric(current.page_views, previous.page_views, "Tracked page views on public Zenvio pages, bots excluded."),
      signups: metric(current.signups, previous.signups, "Accounts created in the period."),
      verifiedSignups: metric(current.verified, previous.verified, "Accounts created in the period whose email is verified."),
      activeBusinesses: metric(current.active_businesses, previous.active_businesses, "Businesses that received at least one appointment in the period."),
      activeUsers: metric(current.active_users, previous.active_users, "People with a signed-in session during the period."),
      publishedBookingPages: metric(current.published_pages, previous.published_pages, "Businesses with at least one active booking page (current, not period-based)."),
      appointments: metric(current.appointments, previous.appointments, "Appointments created in the period, including cancelled ones."),
      completedAppointments: metric(current.completed, previous.completed, "Confirmed appointments whose end time has passed within the period."),
      payingBusinesses: metric(current.paying, previous.paying, "Subscriptions with a Stripe subscription id in an active, trialing or past-due state (current)."),
      mrrCents: metric(current.mrr, previous.mrr, "Sum of the stored monthly amount on active subscriptions, in cents. No estimate is made for records without an amount."),
    },
    trend: trend.rows,
    comparisonNote: `Compared with ${range.previous.from} to ${range.previous.to} (UTC days).`,
  };
}

// ---------------------------------------------------------------------------
// Website
// ---------------------------------------------------------------------------

async function breakdown(name: string, dimension: string, from: string, to: string, db: Db, limit = 12): Promise<BreakdownRow[]> {
  const { rows } = await db.query<{ label: string; value: number }>(
    `select value as label, sum(events)::int as value
       from private.analytics_daily
      where event_name=$1 and dimension=$2 and value<>'' and not is_bot and day between $3::date and $4::date
      group by value order by value desc, label limit $5`,
    [name, dimension, from, to, limit],
  );
  const total = rows.reduce((sum, row) => sum + row.value, 0) || 1;
  return rows.map((row) => ({ ...row, share: Math.round((row.value / total) * 1000) / 10 }));
}

export async function websiteReport(range: DateRange, db: Db = getPool()): Promise<WebsiteReport> {
  const [totals, pages, landing, referrers, devices, browsers, systems, countries, trend] = await Promise.all([
    db.query<{ page_views: number; visitors: number; sessions: number; new_visitors: number }>(
      `select
         (select coalesce(sum(events),0)::int from private.analytics_daily where event_name=$3 and dimension='total' and not is_bot and day between $1::date and $2::date) page_views,
         (select count(distinct visitor_id)::int from private.analytics_visitor_days where event_name=$3 and dimension='total' and day between $1::date and $2::date) visitors,
         (select count(*)::int from private.analytics_session_days where day between $1::date and $2::date) sessions,
         (select count(*)::int from (
            select visitor_id from private.analytics_visitor_days where event_name=$3 and dimension='total'
             group by visitor_id having min(day) between $1::date and $2::date) first_seen) new_visitors`,
      [range.from, range.to, VISITOR_EVENT],
    ),
    breakdown(VISITOR_EVENT, "page", range.from, range.to, db, 15),
    breakdown(VISITOR_EVENT, "landing", range.from, range.to, db, 15),
    breakdown(VISITOR_EVENT, "referrer", range.from, range.to, db, 12),
    breakdown(VISITOR_EVENT, "device", range.from, range.to, db),
    breakdown(VISITOR_EVENT, "browser", range.from, range.to, db),
    breakdown(VISITOR_EVENT, "os", range.from, range.to, db),
    breakdown(VISITOR_EVENT, "country", range.from, range.to, db, 15),
    db.query<{ day: string; pageViews: number; visitors: number }>(
      `select d::date::text as day,
         coalesce((select sum(events) from private.analytics_daily where day=d::date and event_name=$3 and dimension='total' and not is_bot),0)::int as "pageViews",
         coalesce((select sum(visitors) from private.analytics_daily where day=d::date and event_name=$3 and dimension='total'),0)::int as visitors
       from generate_series($1::date,$2::date,interval '1 day') d`,
      [range.from, range.to, VISITOR_EVENT],
    ),
  ]);
  const t = totals.rows[0];
  return {
    range: { from: range.from, to: range.to, days: range.days },
    totals: {
      pageViews: t.page_views,
      visitors: t.visitors,
      sessions: t.sessions,
      newVisitors: t.visitors ? t.new_visitors : null,
      returningVisitors: t.visitors ? Math.max(0, t.visitors - t.new_visitors) : null,
    },
    pages,
    landingPages: landing,
    referrers,
    devices,
    browsers,
    operatingSystems: systems,
    countries,
    trend: trend.rows,
  };
}

// ---------------------------------------------------------------------------
// Acquisition
// ---------------------------------------------------------------------------

const SEARCH_HOSTS = /google|bing|duckduckgo|yahoo|ecosia|brave|yandex|baidu|startpage/;
const SOCIAL_HOSTS = /facebook|instagram|linkedin|t\.co|twitter|x\.com|tiktok|youtube|reddit|pinterest|threads/;

/**
 * Classifies each attributed visitor into one acquisition channel. Visitors with
 * no tag and no referrer are the direct remainder, so the channel totals always
 * add up to the period's unique visitors.
 */
export function channelBreakdown(
  rows: { source: string | null; referrer: string | null; medium: string | null }[],
  totalVisitors: number,
): { label: string; value: number }[] {
  const counts = new Map<string, number>();
  let attributed = 0;
  for (const row of rows) {
    const medium = (row.medium ?? "").toLowerCase();
    const source = (row.source ?? "").toLowerCase();
    let channel: string | null = null;
    if (/paid|ppc|cpc|display|ads?$/.test(medium)) channel = "Paid campaigns";
    else if (/email|newsletter/.test(medium)) channel = "Email";
    else if (source && /facebook|instagram|linkedin|twitter|tiktok|youtube|social|pinterest/.test(source)) channel = "Social";
    else if (source && /google|bing|duckduckgo|yahoo|seo|organic/.test(source)) channel = "Organic search";
    else if (source) channel = "Referral";
    else if (row.referrer) channel = SEARCH_HOSTS.test(row.referrer) ? "Organic search" : SOCIAL_HOSTS.test(row.referrer) ? "Social" : "Referral";
    if (!channel) continue;
    counts.set(channel, (counts.get(channel) ?? 0) + 1);
    attributed += 1;
  }
  const direct = Math.max(0, totalVisitors - attributed);
  if (direct) counts.set("Direct", direct);
  return [...counts.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
}

export async function acquisitionReport(range: DateRange, db: Db = getPool()): Promise<AcquisitionReport> {
  const [channelRows, sources, mediums, campaignRows, landingRows, mapped, drivenVisitors] = await Promise.all([
    // One row per visitor with their first tagged source/referrer, so channel
    // totals are people (not page views) and a visitor is counted once.
    db.query<{ source: string | null; referrer: string | null; medium: string | null }>(
      `select
         max(value) filter (where dimension='source') as source,
         max(value) filter (where dimension='referrer') as referrer,
         max(value) filter (where dimension='medium') as medium
       from private.analytics_visitor_days
      where event_name=$1 and day between $2::date and $3::date
        and dimension in ('source','referrer','medium')
      group by visitor_id`,
      [VISITOR_EVENT, range.from, range.to],
    ),
    breakdown(VISITOR_EVENT, "source", range.from, range.to, db, 15),
    breakdown(VISITOR_EVENT, "medium", range.from, range.to, db, 10),
    db.query<{ campaign: string; source: string | null; visitors: number; signups: number; businesses: number }>(
      `with reach as (
         select value as campaign, sum(visitors)::int visitors
           from private.analytics_daily
          where event_name=$1 and dimension='campaign' and not is_bot and day between $2::date and $3::date
          group by value),
       source as (
         select campaign, min(source) source from private.analytics_events
          where campaign is not null and source is not null and occurred_at >= $2::date and occurred_at < ($3::date + 1)
          group by campaign)
       select r.campaign, s.source, r.visitors,
         coalesce((select count(distinct e.user_id) from private.analytics_events e
                    where e.campaign=r.campaign and e.user_id is not null and e.occurred_at >= $2::date and e.occurred_at < ($3::date + 1)),0)::int signups,
         coalesce((select count(distinct e.business_id) from private.analytics_events e
                    where e.campaign=r.campaign and e.business_id is not null and e.occurred_at >= $2::date and e.occurred_at < ($3::date + 1)),0)::int businesses
       from reach r left join source s on s.campaign=r.campaign
       order by r.visitors desc limit 10`,
      [VISITOR_EVENT, range.from, range.to],
    ),
    // Landing pages with a signup rate, counting only visitors we can map to an account.
    db.query<{ landing: string; visitors: number; signups: number }>(
      `with v as (select value as landing, count(distinct visitor_id)::int visitors, array_agg(distinct visitor_id) ids
                    from private.analytics_visitor_days
                   where event_name=$1 and dimension='landing' and day between $2::date and $3::date
                   group by value),
            u as (select distinct visitor_id, user_id from private.analytics_events
                   where user_id is not null and visitor_id is not null and occurred_at >= $2::date and occurred_at < ($3::date + 1))
       select v.landing, v.visitors, count(distinct u.user_id)::int signups
         from v left join u on u.visitor_id = any(v.ids)
        group by v.landing, v.visitors order by v.visitors desc limit 10`,
      [VISITOR_EVENT, range.from, range.to],
    ),
    db.query<{ total: number }>(
      `select count(distinct user_id)::int total from private.analytics_events
        where visitor_id is not null and user_id is not null and occurred_at >= $1::date and occurred_at < ($2::date + 1)`,
      [range.from, range.to],
    ),
    db.query<{ total: number }>(
      `select count(distinct visitor_id)::int total from private.analytics_visitor_days
        where event_name=$1 and dimension='total' and day between $2::date and $3::date`,
      [VISITOR_EVENT, range.from, range.to],
    ),
  ]);
  const shares = (rows: { label: string; value: number }[]): BreakdownRow[] => {
    const total = rows.reduce((sum, row) => sum + row.value, 0) || 1;
    return rows.map((row) => ({ ...row, share: Math.round((row.value / total) * 1000) / 10 }));
  };
  const mappedAccounts = mapped.rows[0]?.total ?? 0;
  return {
    range: { from: range.from, to: range.to, days: range.days },
    channels: shares(channelBreakdown(channelRows.rows, drivenVisitors.rows[0]?.total ?? 0)),
    sources,
    mediums,
    campaigns: campaignRows.rows,
    landingSignups: landingRows.rows.map((row) => ({
      landing: row.landing,
      visitors: row.visitors,
      signups: row.signups,
      rate: row.visitors ? Math.round((row.signups / row.visitors) * 1000) / 10 : null,
    })),
    note: mappedAccounts
      ? `Signup attribution comes from ${mappedAccounts.toLocaleString()} visitor-to-account links recorded in the period. Landings without a recorded account show no conversion rather than zero.`
      : "No visitor-to-account links were recorded in this period, so signup attribution is not available yet. Channel and landing volumes are measured; conversions are not claimed.",
  };
}

// ---------------------------------------------------------------------------
// Funnels
// ---------------------------------------------------------------------------

export async function funnelReport(range: DateRange, db: Db = getPool()): Promise<FunnelReport> {
  const { rows } = await db.query<{
    visitors: number;
    pricing: number;
    signup_start: number;
    registrations: number;
    verified: number;
    onboarded: number;
    published: number;
    first_booking: number;
  }>(
    `select
       (select count(distinct visitor_id)::int from private.analytics_visitor_days
         where event_name='page_view' and dimension='total' and day between $1::date and $2::date) visitors,
       (select count(distinct visitor_id)::int from private.analytics_events
         where name='pricing_view' and visitor_id is not null and occurred_at >= $1::date and occurred_at < ($2::date + 1)) pricing,
       (select count(distinct visitor_id)::int from private.analytics_events
         where name in ('signup_start','registration_started') and visitor_id is not null and occurred_at >= $1::date and occurred_at < ($2::date + 1)) signup_start,
       (select count(*)::int from public."user" where "createdAt" >= $1::date and "createdAt" < ($2::date + 1)) registrations,
       (select count(*)::int from public."user" where "emailVerified" and "createdAt" >= $1::date and "createdAt" < ($2::date + 1)) verified,
       (select count(distinct e.user_id)::int from private.analytics_events e
         where e.name='onboarding_completed' and e.user_id is not null and e.occurred_at >= $1::date and e.occurred_at < ($2::date + 1)) onboarded,
       (select count(distinct e.user_id)::int from private.analytics_events e
         where e.name='booking_page_published' and e.user_id is not null and e.occurred_at >= $1::date and e.occurred_at < ($2::date + 1)) published,
       (select count(distinct b.user_id)::int from public.bookings b
         where b.created_at >= $1::date and b.created_at < ($2::date + 1)) first_booking`,
    [range.from, range.to],
  );
  const r = rows[0];
  const stages: FunnelReport["stages"] = [];
  const push = (id: string, label: string, unit: "visitors" | "businesses", count: number, previous: number | null) => {
    const conversion = previous === null || !previous ? null : Math.round((count / previous) * 1000) / 10;
    stages.push({
      id,
      label,
      unit,
      count,
      conversion,
      dropOff: conversion === null ? null : Math.max(0, Math.round((100 - conversion) * 10) / 10),
      medianDays: null,
    });
  };
  push("visitor", "Website visitor", "visitors", r.visitors, null);
  push("pricing", "Pricing page viewed", "visitors", r.pricing, r.visitors);
  push("signup_started", "Signup started", "visitors", r.signup_start, r.pricing);
  // From here the funnel switches to accounts: anonymous visitor identity does
  // not survive registration unless the browser carried the same visitor id.
  push("registered", "Registration completed", "businesses", r.registrations, null);
  push("verified", "Email verified", "businesses", r.verified, r.registrations);
  push("onboarded", "Onboarding completed", "businesses", r.onboarded, r.verified);
  push("published", "Booking page published", "businesses", r.published, r.onboarded);
  push("first_booking", "First appointment received", "businesses", r.first_booking, r.published);
  return {
    range: { from: range.from, to: range.to, days: range.days },
    stages,
    note:
      "Stages 1–3 count distinct visitors; stages 4–8 count businesses that completed the step in this period. Conversion from stage 3 to 4 is not shown because anonymous visitor identity cannot be joined to a new account without a recorded link.",
  };
}

// ---------------------------------------------------------------------------
// Product
// ---------------------------------------------------------------------------

const PRODUCT_EVENTS = Object.entries(eventCatalog).filter(([, definition]) => definition.kind !== "client" && definition.category !== "website" && definition.category !== "conversion");

export async function productReport(range: DateRange, db: Db = getPool()): Promise<ProductReport> {
  const names = PRODUCT_EVENTS.map(([name]) => name);
  const [counts, weekly, monthly, multi, lowAdoption] = await Promise.all([
    db.query<{ event: string; count: number; businesses: number }>(
      `select e.name as event, count(*)::int as count, count(distinct e.business_id)::int as businesses
         from private.analytics_events e
        where e.name = any($1::text[]) and e.occurred_at >= $2::date and e.occurred_at < ($3::date + 1)
        group by e.name order by count desc`,
      [names, range.from, range.to],
    ),
    db.query<{ week: string; businesses: number }>(
      `select date_trunc('week', occurred_at)::date::text as week, count(distinct business_id)::int as businesses
         from private.analytics_events
        where business_id is not null and name = any($1::text[]) and occurred_at >= $2::date and occurred_at < ($3::date + 1)
        group by 1 order by 1`,
      [names, range.from, range.to],
    ),
    db.query<{ businesses: number }>(
      `select count(distinct business_id)::int as businesses from private.analytics_events
        where business_id is not null and name = any($1::text[]) and occurred_at >= now()-interval '30 days'`,
      [names],
    ),
    db.query<{ businesses: number }>(
      `select count(*)::int as businesses from (
         select business_id from private.analytics_events
          where business_id is not null and name = any($1::text[]) and occurred_at >= $2::date and occurred_at < ($3::date + 1)
          group by business_id having count(distinct name) > 1) x`,
      [names, range.from, range.to],
    ),
    db.query<{ event: string; count: number }>(
      `select e.name as event, count(*)::int as count from private.analytics_events e
        where e.name = any($1::text[]) and e.occurred_at >= $2::date and e.occurred_at < ($3::date + 1)
        group by e.name having count(*) < 3 order by count`,
      [names, range.from, range.to],
    ),
  ]);
  const byName = new Map(counts.rows.map((row) => [row.event, row]));
  const features = PRODUCT_EVENTS.map(([name, definition]) => ({
    event: name,
    label: definition.label,
    category: definition.category,
    count: byName.get(name)?.count ?? 0,
    businesses: byName.get(name)?.businesses ?? 0,
  })).sort((a, b) => b.count - a.count);
  const active = monthly.rows[0]?.businesses ?? 0;
  const totalBusinesses = (
    await db.query<{ total: number }>("select count(*)::int total from public.profiles")
  ).rows[0].total;
  return {
    range: { from: range.from, to: range.to, days: range.days },
    features,
    weeklyActiveBusinesses: weekly.rows,
    monthlyActiveBusinesses: active,
    multiFeatureBusinesses: multi.rows[0]?.businesses ?? 0,
    adoptionRate: totalBusinesses ? Math.round((active / totalBusinesses) * 1000) / 10 : null,
    lowAdoption: lowAdoption.rows.map((row) => ({
      event: row.event,
      label: eventCatalog[row.event]?.label ?? row.event,
      count: row.count,
    })),
    note:
      "Usage counts only events emitted by implemented features. A zero means no event was recorded in the period, which can also mean the business did not use the feature.",
  };
}

// ---------------------------------------------------------------------------
// Customers
// ---------------------------------------------------------------------------

export async function customerReport(range: DateRange, db: Db = getPool()): Promise<CustomerReport> {
  const [totals, cohorts, timeToBooking, health] = await Promise.all([
    db.query<{
      new_businesses: number;
      total_businesses: number;
      verified: number;
      active: number;
      inactive: number;
      published: number;
      receiving: number;
      dormant: number;
    }>(
      `with last_seen as (
         select p.id, max(greatest(s."createdAt", s."updatedAt")) as seen
           from public.profiles p left join public.session s on s."userId" = p.id group by p.id)
       select
         (select count(*)::int from public.profiles where created_at >= $1::date and created_at < ($2::date + 1)) new_businesses,
         (select count(*)::int from public.profiles) total_businesses,
         (select count(*)::int from public.profiles p join public."user" u on u.id=p.id where u."emailVerified") verified,
         (select count(*)::int from last_seen where seen >= now()-interval '30 days') active,
         (select count(*)::int from last_seen where seen is null or seen < now()-interval '30 days') inactive,
         (select count(distinct user_id)::int from public.event_types where active) published,
         (select count(distinct user_id)::int from public.bookings where starts_at >= $1::date and starts_at < ($2::date + 1)) receiving,
         (select count(*)::int from last_seen l where (l.seen is null or l.seen < now()-interval '30 days')
            and not exists (select 1 from public.bookings b where b.user_id=l.id and b.created_at >= now()-interval '30 days')) dormant`,
      [range.from, range.to],
    ),
    // Weekly signup cohorts and whether those businesses signed in again later.
    db.query<{ cohort: string; size: number; d7: number; d30: number; d90: number }>(
      `with cohorts as (
         select id, date_trunc('week', created_at)::date as cohort from public.profiles
          where created_at >= now()-interval '120 days'),
       activity as (
         select c.id, c.cohort, max(greatest(s."createdAt", s."updatedAt")) as seen
           from cohorts c left join public.session s on s."userId"=c.id group by c.id, c.cohort)
       select cohort::text, count(*)::int size,
         count(*) filter (where seen >= cohort + interval '7 days')::int d7,
         count(*) filter (where seen >= cohort + interval '30 days')::int d30,
         count(*) filter (where seen >= cohort + interval '90 days')::int d90
       from activity group by cohort order by cohort desc limit 8`,
    ),
    db.query<{ median_days: number | null; sample: number }>(
      `select percentile_cont(0.5) within group (order by extract(epoch from (b.first_booking - p.created_at))/86400)::float median_days,
              count(*)::int sample
         from public.profiles p join (select user_id, min(created_at) first_booking from public.bookings group by user_id) b on b.user_id=p.id
        where b.first_booking >= $1::date and b.first_booking < ($2::date + 1)`,
      [range.from, range.to],
    ),
    db.query<{ business_id: string; name: string; slug: string; last_sign_in: string | null; appointments: number; published: number }>(
      `select p.id business_id, p.name, p.slug,
         (select max(greatest(s."createdAt", s."updatedAt"))::text from public.session s where s."userId"=p.id) last_sign_in,
         (select count(*)::int from public.bookings b where b.user_id=p.id and b.created_at >= now()-interval '30 days') appointments,
         (select count(*)::int from public.event_types e where e.user_id=p.id and e.active) published
       from public.profiles p
       order by last_sign_in asc nulls first limit 40`,
    ),
  ]);
  const t = totals.rows[0];
  return {
    range: { from: range.from, to: range.to, days: range.days },
    totals: {
      newBusinesses: t.new_businesses,
      totalBusinesses: t.total_businesses,
      verifiedBusinesses: t.verified,
      activeBusinesses: t.active,
      inactiveBusinesses: t.inactive,
      withPublishedPages: t.published,
      receivingAppointments: t.receiving,
      noRecentActivity: t.dormant,
    },
    retention: cohorts.rows.map((row) => ({
      cohort: row.cohort,
      size: row.size,
      d7: row.size ? Math.round((row.d7 / row.size) * 1000) / 10 : null,
      d30: row.size ? Math.round((row.d30 / row.size) * 1000) / 10 : null,
      d90: row.size ? Math.round((row.d90 / row.size) * 1000) / 10 : null,
    })),
    timeToFirstBooking: {
      medianDays: timeToBooking.rows[0]?.median_days === null ? null : Math.round((timeToBooking.rows[0]?.median_days ?? 0) * 10) / 10,
      sample: timeToBooking.rows[0]?.sample ?? 0,
    },
    health: health.rows.map((row) => {
      const issues: string[] = [];
      if (!row.last_sign_in) issues.push("Never signed in");
      else if (Date.parse(row.last_sign_in) < Date.now() - 30 * 86400000) issues.push("No sign-in for 30+ days");
      if (!row.appointments) issues.push("No appointments in 30 days");
      if (!row.published) issues.push("No active booking page");
      return {
        businessId: row.business_id,
        name: row.name,
        slug: row.slug,
        lastSignIn: row.last_sign_in,
        appointments30d: row.appointments,
        publishedPages: row.published,
        issues,
      };
    }),
    note:
      "Activity is measured from session records. Health flags are advisory only: nothing here contacts a customer or changes a subscription.",
  };
}

// ---------------------------------------------------------------------------
// Revenue
// ---------------------------------------------------------------------------

export async function revenueReport(range: DateRange, db: Db = getPool()): Promise<RevenueReport> {
  const [snap, plans, events] = await Promise.all([
    snapshot(range.from, range.to, db),
    db.query<{ plan: string; businesses: number; mrr: number }>(
      `select plan, count(*)::int businesses, coalesce(sum(coalesce(monthly_amount_cents,0)),0)::int mrr
         from private.subscriptions
        where subscription_id is not null and status in ('active','trialing','past_due')
        group by plan order by mrr desc`,
    ),
    db.query<{ name: string; total: number }>(
      `select name, count(*)::int total from private.analytics_events
        where name in ('subscription_activated','subscription_canceled','subscription_upgraded','subscription_downgraded','payment_failed','invoice_paid')
          and occurred_at >= $1::date and occurred_at < ($2::date + 1)
        group by name`,
      [range.from, range.to],
    ),
  ]);
  const counts = new Map(events.rows.map((row) => [row.name, row.total]));
  const paying = snap.paying;
  const mrr = snap.mrr;
  return {
    range: { from: range.from, to: range.to, days: range.days },
    available: true,
    mrrCents: mrr,
    arrCents: mrr * 12,
    payingBusinesses: paying,
    newSubscriptions: counts.get("subscription_activated") ?? null,
    cancellations: counts.get("subscription_canceled") ?? null,
    upgrades: counts.get("subscription_upgraded") ?? null,
    downgrades: counts.get("subscription_downgraded") ?? null,
    failedPayments: counts.get("payment_failed") ?? null,
    byPlan: plans.rows.map((row) => ({ plan: row.plan, businesses: row.businesses, mrrCents: row.mrr })),
    // The subscription record does not store the billing interval, so this mix
    // is reported only once activation events record it.
    intervalMix: { monthly: 0, annual: 0 },
    arpbCents: paying ? Math.round(mrr / paying) : null,
    churnRate: null,
    freeToPaid: null,
    couponsRedeemed: null,
    note:
      "MRR is the sum of the stored monthly amount on active subscriptions. Cancellations, upgrades and failed payments appear only where billing events were recorded; interval mix, churn, coupon and free-to-paid rates are not shown because the subscription record does not carry enough verified history to compute them.",
  };
}

// ---------------------------------------------------------------------------
// Live activity
// ---------------------------------------------------------------------------

export async function liveReport(
  input: { after?: string; category?: string; search?: string; limit?: number },
  db: Db = getPool(),
): Promise<LiveReport> {
  const limit = Math.min(Math.max(input.limit ?? 50, 1), 100);
  const categoryNames = Object.entries(eventCatalog)
    .filter(([, definition]) => definition.category === input.category)
    .map(([name]) => name);
  const after = Number(input.after || 0);
  const search = (input.search || "").trim().toLowerCase();
  const { rows } = await db.query<{
    id: string;
    name: string;
    occurred_at: string;
    business: string | null;
    path: string | null;
    detail: string | null;
  }>(
    `select e.id::text, e.name, e.occurred_at::text, p.name as business, e.path, e.properties::text as detail
       from private.analytics_events e
       left join public.profiles p on p.id=e.business_id
      where ($1::bigint = 0 or e.id < $1::bigint)
        and ($2::text = '' or e.name = any($3::text[]))
        and ($4::text = '' or position($4 in lower(e.name || ' ' || coalesce(p.name,'') || ' ' || coalesce(e.path,''))) > 0)
      order by e.id desc limit ${limit}`,
    [after, input.category ? "category" : "", categoryNames.length ? categoryNames : [""], search],
  );
  const severityFor = (name: string, detail: string | null) => {
    if (/(failed|failure|bounced|error)/i.test(name) || /fail/i.test(detail ?? "")) return "high" as const;
    if (name === "payment_failed") return "critical" as const;
    return "info" as const;
  };
  const events: LiveEvent[] = rows.map((row) => {
    const definition = eventCatalog[row.name];
    return {
      id: row.id,
      name: row.name,
      label: definition?.label ?? row.name,
      category: definition?.category ?? "system",
      severity: severityFor(row.name, null),
      occurredAt: row.occurred_at,
      path: row.path,
      business: row.business,
      account: null,
      detail: row.detail && row.detail !== "{}" ? row.detail : null,
    };
  });
  return {
    events,
    nextCursor: rows.length === limit ? rows[rows.length - 1].id : null,
    categories: [...new Set(Object.values(eventCatalog).map((definition) => definition.category))].map((id) => ({
      id,
      label: id.replaceAll("-", " "),
    })),
  };
}

// ---------------------------------------------------------------------------
// Link analytics
// ---------------------------------------------------------------------------

export async function linksReport(range: DateRange, db: Db = getPool()): Promise<LinksReport> {
  const [links, totals, campaigns, trend, sources, devices, countries, referrers, conversions] = await Promise.all([
    db.query<{
      id: string;
      slug: string;
      name: string;
      destination: string;
      campaign: string | null;
      enabled: boolean;
      expires_at: string | null;
      created_at: string;
      clicks: number;
      visitors: number;
      bots: number;
      registrations: number;
      bookings: number;
    }>(
      `select l.id,l.slug,l.name,l.destination,l.campaign,l.enabled,l.expires_at::text,l.created_at::text,
         coalesce(c.clicks,0)::int clicks, coalesce(c.visitors,0)::int visitors, coalesce(c.bots,0)::int bots,
         coalesce(r.registrations,0)::int registrations, coalesce(r.bookings,0)::int bookings
       from private.tracked_links l
       left join lateral (
         select count(*) filter (where not is_bot)::int clicks,
                count(distinct visitor_id) filter (where not is_bot)::int visitors,
                count(*) filter (where is_bot)::int bots
           from private.tracked_link_clicks k
          where k.link_id=l.id and k.occurred_at >= $1::date and k.occurred_at < ($2::date + 1)) c on true
       left join lateral (
         select count(distinct subject_key) filter (where event_name='registration_completed')::int registrations,
                count(distinct subject_key) filter (where event_name='appointment_created')::int bookings
           from private.link_conversions v
          where v.link_id=l.id and v.occurred_at >= $1::date and v.occurred_at < ($2::date + 1)) r on true
       order by clicks desc, l.created_at desc limit 200`,
      [range.from, range.to],
    ),
    db.query<{ clicks: number; visitors: number; bots: number }>(
      `select count(*) filter (where not is_bot)::int clicks,
              count(distinct visitor_id) filter (where not is_bot)::int visitors,
              count(*) filter (where is_bot)::int bots
         from private.tracked_link_clicks where occurred_at >= $1::date and occurred_at < ($2::date + 1)`,
      [range.from, range.to],
    ),
    db.query<{ campaign: string; clicks: number; visitors: number; registrations: number }>(
      `select coalesce(nullif(k.campaign,''),'none') as campaign,
              count(*) filter (where not k.is_bot)::int clicks,
              count(distinct k.visitor_id) filter (where not k.is_bot)::int visitors,
              coalesce((select count(distinct v.subject_key) from private.link_conversions v
                 join private.tracked_links l2 on l2.id=v.link_id
                where v.event_name='registration_completed' and l2.campaign=k.campaign
                  and v.occurred_at >= $1::date and v.occurred_at < ($2::date + 1)),0)::int registrations
         from private.tracked_link_clicks k
        where k.occurred_at >= $1::date and k.occurred_at < ($2::date + 1)
        group by k.campaign order by clicks desc limit 10`,
      [range.from, range.to],
    ),
    db.query<{ day: string; clicks: number; visitors: number }>(
      `select d::date::text as day,
         coalesce((select count(*) from private.tracked_link_clicks where occurred_at::date=d::date and not is_bot),0)::int clicks,
         coalesce((select count(distinct visitor_id) from private.tracked_link_clicks where occurred_at::date=d::date and not is_bot),0)::int visitors
       from generate_series($1::date,$2::date,interval '1 day') d`,
      [range.from, range.to],
    ),
    db.query<{ label: string; value: number }>(
      `select coalesce(nullif(source,''),'direct') label, count(*)::int value from private.tracked_link_clicks
        where occurred_at >= $1::date and occurred_at < ($2::date + 1) and not is_bot group by 1 order by 2 desc limit 10`,
      [range.from, range.to],
    ),
    db.query<{ label: string; value: number }>(
      `select coalesce(device,'unknown') label, count(*)::int value from private.tracked_link_clicks
        where occurred_at >= $1::date and occurred_at < ($2::date + 1) and not is_bot group by 1 order by 2 desc`,
      [range.from, range.to],
    ),
    db.query<{ label: string; value: number }>(
      `select coalesce(country,'unknown') label, count(*)::int value from private.tracked_link_clicks
        where occurred_at >= $1::date and occurred_at < ($2::date + 1) and not is_bot group by 1 order by 2 desc limit 15`,
      [range.from, range.to],
    ),
    db.query<{ label: string; value: number }>(
      `select coalesce(referrer_host,'direct') label, count(*)::int value from private.tracked_link_clicks
        where occurred_at >= $1::date and occurred_at < ($2::date + 1) and not is_bot group by 1 order by 2 desc limit 10`,
      [range.from, range.to],
    ),
    db.query<{ event: string; count: number }>(
      `select event_name event, count(distinct subject_key)::int count from private.link_conversions
        where occurred_at >= $1::date and occurred_at < ($2::date + 1) group by 1 order by 2 desc`,
      [range.from, range.to],
    ),
  ]);
  const totalsRow = totals.rows[0];
  const share = (rows: { label: string; value: number }[]): BreakdownRow[] => {
    const total = rows.reduce((sum, row) => sum + row.value, 0) || 1;
    return rows.map((row) => ({ ...row, share: Math.round((row.value / total) * 1000) / 10 }));
  };
  const conversionCount = new Map(conversions.rows.map((row) => [row.event, row.count]));
  const clicks = totalsRow?.clicks ?? 0;
  return {
    range: { from: range.from, to: range.to, days: range.days },
    totals: {
      clicks,
      uniqueVisitors: totalsRow?.visitors ?? 0,
      botClicks: totalsRow?.bots ?? 0,
      registrations: conversionCount.get("registration_completed") ?? 0,
      bookings: conversionCount.get("appointment_created") ?? 0,
    },
    links: links.rows.map((row) => ({
      id: row.id,
      slug: row.slug,
      name: row.name,
      destination: row.destination,
      campaign: row.campaign,
      enabled: row.enabled,
      expiresAt: row.expires_at,
      clicks: row.clicks,
      uniqueVisitors: row.visitors,
      botClicks: row.bots,
      registrations: row.registrations,
      bookings: row.bookings,
      createdAt: row.created_at,
    })),
    campaigns: campaigns.rows.map((row) => ({
      campaign: row.campaign,
      clicks: row.clicks,
      uniqueVisitors: row.visitors,
      registrations: row.registrations,
    })),
    trend: trend.rows.map((row) => ({ day: row.day, clicks: row.clicks, uniqueVisitors: row.visitors })),
    sources: share(sources.rows),
    devices: share(devices.rows),
    countries: share(countries.rows),
    referrers: share(referrers.rows),
    conversions: ["registration_completed", "email_verified", "onboarding_completed", "booking_page_published", "appointment_created"].map((event) => ({
      event,
      label: eventCatalog[event]?.label ?? event,
      count: conversionCount.get(event) ?? 0,
      rate: clicks ? Math.round(((conversionCount.get(event) ?? 0) / clicks) * 1000) / 10 : null,
    })),
    note:
      "Total clicks count human click events; unique visitors count distinct first-party visitor ids. Bot and link-preview traffic is stored separately and never included in either figure.",
  };
}

// ---------------------------------------------------------------------------
// System health
// ---------------------------------------------------------------------------

export async function healthReport(db: Db = getPool()): Promise<HealthReport> {
  let databaseLatency: number | null = null;
  try {
    const probe = Date.now();
    await db.query("select 1");
    databaseLatency = Date.now() - probe;
  } catch {
    databaseLatency = null;
  }
  const [incidents, counts, webhook, jobs, delivery, latest, applied] = await Promise.all([
    db.query<{
      id: string;
      kind: string;
      severity: string;
      route: string;
      occurred_at: string;
      status_code: number | null;
      duration_ms: number | null;
      detail: unknown;
    }>(
      `select id::text,kind,severity,route,occurred_at::text,status_code,duration_ms,detail
         from private.system_events where occurred_at >= now()-interval '7 days'
        order by occurred_at desc limit 50`,
    ),
    db.query<{ severity: string; count: number }>(
      "select severity,count(*)::int count from private.system_events where occurred_at >= now()-interval '24 hours' group by severity",
    ),
    db.query<{ failed: number }>(
      "select count(*)::int failed from private.system_events where occurred_at >= now()-interval '24 hours' and kind like 'webhook%'",
    ),
    db.query<{ failed: number }>(
      "select count(*)::int failed from private.system_events where occurred_at >= now()-interval '24 hours' and kind like 'job%'",
    ),
    db.query<{ email_failed: number; sms_failed: number }>(
      `select count(*) filter (where name='email_failed')::int email_failed,
              count(*) filter (where name='sms_failed')::int sms_failed
         from private.analytics_events where occurred_at >= now()-interval '24 hours'`,
    ),
    db.query<{ name: string }>("select name from private.schema_migrations order by name desc limit 1"),
    db.query<{ total: number }>("select count(*)::int total from private.schema_migrations"),
  ]);
  const counts24h = counts.rows;
  return {
    checkedAt: new Date().toISOString(),
    api: {
      status: databaseLatency === null ? "down" : databaseLatency < 1500 ? "ok" : "degraded",
      latencyMs: databaseLatency,
    },
    database: {
      configured: true,
      latencyMs: databaseLatency,
      appliedMigrations: applied.rows[0]?.total ?? null,
    },
    incidents24h: ["critical", "high", "medium", "low"].map((severity) => ({
      severity,
      count: counts24h.find((row) => row.severity === severity)?.count ?? 0,
    })),
    incidents: incidents.rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      severity: row.severity,
      route: row.route,
      occurredAt: row.occurred_at,
      statusCode: row.status_code,
      durationMs: row.duration_ms,
      detail: JSON.stringify(row.detail ?? {}).slice(0, 400),
    })),
    webhook: { processed24h: 0, failed24h: webhook.rows[0]?.failed ?? 0 },
    jobs: { failed24h: jobs.rows[0]?.failed ?? 0 },
    delivery: {
      emailFailed24h: delivery.rows[0]?.email_failed ?? 0,
      smsFailed24h: delivery.rows[0]?.sms_failed ?? 0,
    },
    migration: { latest: latest.rows[0]?.name ?? null },
    note:
      "Health reflects this request's own database round trip plus failures recorded by the platform. Uptime percentages are not shown because there is no historical probe data to support them.",
  };
}

export { notTracked, daySeries };
