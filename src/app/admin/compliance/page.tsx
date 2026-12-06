import { requireAdminPage } from "@/lib/page-session";
import { AdminPageHeader } from "@/components/admin-page-header";
import { AdminTabs } from "@/components/admin-tabs";
import { loadCompliance } from "@/components/compliance/data";
import { complianceViews, resolveComplianceView, type ComplianceSection } from "@/components/compliance/tabs";
import { OverviewSection } from "@/components/compliance/overview";
import { LegalSection } from "@/components/compliance/legal";
import { PrivacySection } from "@/components/compliance/privacy";
import { ConsentSection } from "@/components/compliance/consent";
import { AccessibilitySection } from "@/components/compliance/accessibility";
import { SecuritySection } from "@/components/compliance/security";
import { CommunicationsSection } from "@/components/compliance/communications";
import { BillingSection } from "@/components/compliance/billing";
import { RequestsSection } from "@/components/compliance/requests";
import { IncidentsSection } from "@/components/compliance/incidents";
import { SubprocessorsSection } from "@/components/compliance/subprocessors";
import { EvidenceSection } from "@/components/compliance/evidence";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Compliance · Admin",
  robots: { index: false, follow: false },
};

type Query = { tab?: string };

const HEADERS: Record<ComplianceSection, { title: string; description: string }> = {
  overview: {
    title: "Compliance overview",
    description:
      "Self-assessed status for every area, with the fact each item was written against. Nothing here is a compliance claim.",
  },
  legal: {
    title: "Legal documents",
    description: "What is published, at which version, and who reviewed it. Page and review copy share one source.",
  },
  privacy: {
    title: "Privacy",
    description: "Coverage of the published notice, request volume and the review state of each privacy control.",
  },
  consent: {
    title: "Consent",
    description: "The analytics consent model as implemented, plus recorded acceptances by document and version.",
  },
  accessibility: {
    title: "Accessibility",
    description: "WCAG 2.2 AA findings with severity, evidence and status. An empty list is not a pass.",
  },
  security: {
    title: "Security",
    description: "Controls the repository actually implements, with owners and review dates.",
  },
  communications: {
    title: "Communications",
    description: "Per-scope SMS consent records and the gaps verified in code. A gap stays until the software changes.",
  },
  billing: {
    title: "Billing & subscriptions",
    description: "Published prices compared with the Terms, and the current checkout gate. Nothing here changes billing.",
  },
  requests: {
    title: "Data requests",
    description: "Privacy requests by stage and the most recent submissions. Outcomes live in the request queue.",
  },
  incidents: {
    title: "Incident records",
    description: "Assessment, containment and notification decisions. Notification is never automated.",
  },
  subprocessors: {
    title: "Subprocessors",
    description: "The providers on the published page and the retention schedule that page states.",
  },
  evidence: {
    title: "Evidence",
    description: "References that support an assessment: documents, scans, commits, tickets and decisions.",
  },
};

const SECTIONS: Record<ComplianceSection, (props: { data: Awaited<ReturnType<typeof loadCompliance>> }) => React.ReactNode | Promise<React.ReactNode>> = {
  overview: OverviewSection,
  legal: LegalSection,
  privacy: PrivacySection,
  consent: ConsentSection,
  accessibility: AccessibilitySection,
  security: SecuritySection,
  communications: CommunicationsSection,
  billing: BillingSection,
  requests: RequestsSection,
  incidents: IncidentsSection,
  subprocessors: SubprocessorsSection,
  evidence: EvidenceSection,
};

export default async function Page({ searchParams }: { searchParams: Promise<Query> }) {
  await requireAdminPage();
  const query = await searchParams;
  const active = resolveComplianceView(query.tab);
  const data = await loadCompliance();
  const Section = SECTIONS[active.id];
  const header = HEADERS[active.id];

  return (
    <>
      <AdminTabs tabs={complianceViews} active={active.id} label="Compliance views" />
      <AdminPageHeader title={header.title} description={header.description} />
      <p className="cp-disclaimer">
        Statuses are recorded by a person. This console does not certify compliance, and “Reviewed and approved” means an
        internal review, not legal sign-off. Counsel review remains required.
      </p>
      <Section data={data} />
    </>
  );
}
