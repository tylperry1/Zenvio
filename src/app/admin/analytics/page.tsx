import "./analytics.css";
import { requireAdminPage } from "@/lib/page-session";
import { analyticsViews, resolveView, type AnalyticsSection } from "@/lib/admin-views";
import { resolveRange, type DateRange } from "@/lib/analytics/range";
import { AdminPageHeader } from "@/components/admin-page-header";
import { AdminTabs } from "@/components/admin-tabs";
import { RangeNav, ErrorPanel } from "@/components/analytics/ui";
import { OverviewSection } from "@/components/analytics/overview";
import { WebsiteSection } from "@/components/analytics/website";
import { AcquisitionSection } from "@/components/analytics/acquisition";
import { FunnelsSection } from "@/components/analytics/funnels";
import { ProductSection } from "@/components/analytics/product";
import { CustomersSection } from "@/components/analytics/customers";
import { RevenueSection } from "@/components/analytics/revenue";
import { LiveSection } from "@/components/analytics/live";
import { HealthSection } from "@/components/analytics/health";
import { LinksSection } from "@/components/analytics/links";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Analytics · Admin",
  robots: { index: false, follow: false },
};

type Query = { tab?: string; preset?: string; from?: string; to?: string; link?: string };
type SectionProps = { range: DateRange; query: Query };

const HEADERS: Record<AnalyticsSection, { title: string; description: string }> = {
  overview: {
    title: "Analytics overview",
    description: "Platform totals, period comparisons and the trends the rest of the console drills into.",
  },
  website: {
    title: "Website analytics",
    description: "First-party page views, visitors, landing pages, referrers and device mix. No fingerprinting.",
  },
  acquisition: {
    title: "Acquisition & marketing",
    description: "Channels, campaigns and landing pages. Conversions appear only where attribution was recorded.",
  },
  funnels: {
    title: "Conversion funnels",
    description: "Visitor to first appointment, stage by stage, with the unit each stage counts made explicit.",
  },
  product: {
    title: "Product analytics",
    description: "Feature usage recorded by the platform itself, and how many businesses adopt each feature.",
  },
  customers: {
    title: "Customer analytics",
    description: "Growth, retention cohorts and an advisory health list. Nothing here contacts a customer.",
  },
  revenue: {
    title: "Revenue analytics",
    description: "Recurring revenue from stored subscription records. Paid checkout remains gated.",
  },
  live: {
    title: "Live activity",
    description: "A rolling feed of registrations, bookings, billing and failures across the platform.",
  },
  health: {
    title: "System health",
    description: "Live probes, recorded incidents and delivery failures. No uptime percentage without history.",
  },
  links: {
    title: "Link analytics",
    description: "First-party tracked links, clicks, bot filtering and attributed conversions.",
  },
};

const SECTIONS: Record<AnalyticsSection, (props: SectionProps) => Promise<React.ReactNode>> = {
  overview: OverviewSection,
  website: WebsiteSection,
  acquisition: AcquisitionSection,
  funnels: FunnelsSection,
  product: ProductSection,
  customers: CustomersSection,
  revenue: RevenueSection,
  live: LiveSection,
  health: HealthSection,
  links: LinksSection,
};

export default async function Page({ searchParams }: { searchParams: Promise<Query> }) {
  // Platform-wide analytics are owner-only: no staff grant opens this console.
  await requireAdminPage();
  const query = await searchParams;
  const active = resolveView(analyticsViews, query.tab);
  const range = resolveRange({ preset: query.preset, from: query.from, to: query.to });
  const header = HEADERS[active.id];
  const Section = SECTIONS[active.id];
  let content: React.ReactNode;
  try {
    content = await Section({ range, query });
  } catch (error) {
    // A failed query renders a clear error; nothing is estimated or hidden.
    content = <ErrorPanel message={error instanceof Error ? error.message : "Unknown error"} />;
  }
  return (
    <>
      <AdminTabs tabs={analyticsViews} active={active.id} label="Analytics views" />
      <AdminPageHeader title={header.title} description={header.description} />
      <RangeNav tab={active.id} preset={range.preset} from={range.from} to={range.to} />
      {content}
    </>
  );
}
