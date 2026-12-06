/**
 * Report contracts shared by the analytics query layer, the admin API and the
 * console components.
 *
 * Every metric carries its definition and whether it is available, so the UI can
 * show "not yet tracked" instead of inventing a zero.
 */

export type Metric = {
  /** Current-period value, or null when the source has no data for it. */
  value: number | null;
  /** Percentage change against the preceding equal-length period, or null. */
  change: number | null;
  /** How this number is defined, shown in a tooltip and the definitions list. */
  definition: string;
};

export type TrendPoint = {
  day: string;
  visitors: number;
  pageViews: number;
  signups: number;
  appointments: number;
};

export type OverviewReport = {
  range: { from: string; to: string; days: number; previousFrom: string; previousTo: string; preset: string };
  metrics: {
    visitors: Metric;
    sessions: Metric;
    pageViews: Metric;
    signups: Metric;
    verifiedSignups: Metric;
    activeBusinesses: Metric;
    activeUsers: Metric;
    publishedBookingPages: Metric;
    appointments: Metric;
    completedAppointments: Metric;
    payingBusinesses: Metric;
    mrrCents: Metric;
  };
  trend: TrendPoint[];
  comparisonNote: string;
};

export type BreakdownRow = { label: string; value: number; share?: number };

export type WebsiteReport = {
  range: { from: string; to: string; days: number };
  totals: { pageViews: number; visitors: number; sessions: number; newVisitors: number | null; returningVisitors: number | null };
  pages: BreakdownRow[];
  landingPages: BreakdownRow[];
  referrers: BreakdownRow[];
  devices: BreakdownRow[];
  browsers: BreakdownRow[];
  operatingSystems: BreakdownRow[];
  countries: BreakdownRow[];
  trend: { day: string; pageViews: number; visitors: number }[];
};

export type AcquisitionReport = {
  range: { from: string; to: string; days: number };
  channels: BreakdownRow[];
  sources: BreakdownRow[];
  mediums: BreakdownRow[];
  campaigns: { campaign: string; source: string | null; visitors: number; signups: number; businesses: number }[];
  landingSignups: { landing: string; visitors: number; signups: number; rate: number | null }[];
  note: string;
};

export type FunnelStage = {
  id: string;
  label: string;
  /** Whether this stage counts people (visitors/users) or businesses. */
  unit: "visitors" | "businesses";
  count: number | null;
  /** Percentage of the previous stage that reached this one. */
  conversion: number | null;
  /** Percentage of the previous stage that did not. */
  dropOff: number | null;
  /** Median days from the first stage, when measurable. */
  medianDays: number | null;
};

export type FunnelReport = {
  range: { from: string; to: string; days: number };
  stages: FunnelStage[];
  note: string;
};

export type ProductReport = {
  range: { from: string; to: string; days: number };
  features: { event: string; label: string; category: string; count: number; businesses: number }[];
  weeklyActiveBusinesses: { week: string; businesses: number }[];
  monthlyActiveBusinesses: number | null;
  multiFeatureBusinesses: number;
  adoptionRate: number | null;
  lowAdoption: { event: string; label: string; count: number }[];
  note: string;
};

export type CustomerReport = {
  range: { from: string; to: string; days: number };
  totals: {
    newBusinesses: number;
    totalBusinesses: number;
    verifiedBusinesses: number;
    activeBusinesses: number;
    inactiveBusinesses: number;
    withPublishedPages: number;
    receivingAppointments: number;
    noRecentActivity: number;
  };
  retention: { cohort: string; size: number; d7: number | null; d30: number | null; d90: number | null }[];
  timeToFirstBooking: { medianDays: number | null; sample: number };
  health: {
    businessId: string;
    name: string;
    slug: string;
    lastSignIn: string | null;
    appointments30d: number;
    publishedPages: number;
    issues: string[];
  }[];
  note: string;
};

export type RevenueReport = {
  range: { from: string; to: string; days: number };
  available: boolean;
  mrrCents: number | null;
  arrCents: number | null;
  payingBusinesses: number | null;
  newSubscriptions: number | null;
  cancellations: number | null;
  upgrades: number | null;
  downgrades: number | null;
  failedPayments: number | null;
  byPlan: { plan: string; businesses: number; mrrCents: number }[];
  intervalMix: { monthly: number; annual: number };
  arpbCents: number | null;
  churnRate: number | null;
  freeToPaid: number | null;
  couponsRedeemed: number | null;
  note: string;
};

export type LiveEvent = {
  id: string;
  name: string;
  label: string;
  category: string;
  severity: "info" | "low" | "medium" | "high" | "critical";
  occurredAt: string;
  path: string | null;
  business: string | null;
  account: string | null;
  detail: string | null;
};

export type LiveReport = {
  events: LiveEvent[];
  nextCursor: string | null;
  categories: { id: string; label: string }[];
};

export type HealthReport = {
  checkedAt: string;
  api: { status: "ok" | "degraded" | "down"; latencyMs: number | null };
  database: { configured: boolean; latencyMs: number | null; appliedMigrations: number | null };
  incidents24h: { severity: string; count: number }[];
  incidents: { id: string; kind: string; severity: string; route: string; occurredAt: string; statusCode: number | null; durationMs: number | null; detail: string }[];
  webhook: { processed24h: number; failed24h: number };
  jobs: { failed24h: number };
  delivery: { emailFailed24h: number; smsFailed24h: number };
  migration: { latest: string | null };
  note: string;
};

export type LinkPerformance = {
  id: string;
  slug: string;
  name: string;
  destination: string;
  campaign: string | null;
  enabled: boolean;
  expiresAt: string | null;
  clicks: number;
  uniqueVisitors: number;
  botClicks: number;
  registrations: number;
  bookings: number;
  createdAt: string;
};

export type LinksReport = {
  range: { from: string; to: string; days: number };
  totals: { clicks: number; uniqueVisitors: number; botClicks: number; registrations: number; bookings: number };
  links: LinkPerformance[];
  campaigns: { campaign: string; clicks: number; uniqueVisitors: number; registrations: number }[];
  trend: { day: string; clicks: number; uniqueVisitors: number }[];
  sources: BreakdownRow[];
  devices: BreakdownRow[];
  countries: BreakdownRow[];
  referrers: BreakdownRow[];
  conversions: { event: string; label: string; count: number; rate: number | null }[];
  note: string;
};
