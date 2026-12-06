import "./seasonal.css";
import { requireAdminPage } from "@/lib/page-session";
import { AdminPageHeader } from "@/components/admin-page-header";
import { SeasonalBrandingAdmin } from "@/components/seasonal-branding-admin";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Seasonal branding · Admin",
  robots: { index: false, follow: false },
};

export default async function Page() {
  await requireAdminPage();
  return (
    <>
      <AdminPageHeader
        title="Seasonal branding"
        description="Website logos, favicons and the installed app icon use one seasonal theme. The original Zenvio artwork stays the permanent fallback."
      />
      <SeasonalBrandingAdmin />
    </>
  );
}
