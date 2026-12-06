import { requireAdminPage } from "@/lib/page-session";
import { AdminPageHeader } from "@/components/admin-page-header";
import { PrivacyQueue } from "@/components/privacy-queue";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Privacy requests · Admin",
  robots: { index: false, follow: false },
};

export default async function Page() {
  await requireAdminPage();
  return (
    <>
      <AdminPageHeader
        title="Privacy requests"
        description="Requests submitted through the public form. Verify the requester, record the outcome, and keep the resolution text factual — it is the record of what was done."
      />
      <PrivacyQueue />
    </>
  );
}
