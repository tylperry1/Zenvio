import Link from "next/link";
import { requirePageSession } from "@/lib/page-session";
import { PlatformSupport } from "@/components/platform-support";
export const dynamic = "force-dynamic";
export const metadata = { title: "Zenvio support" };
export default async function Page() {
  await requirePageSession();
  return (
    <>
      <div className="sp-help-links">
        <Link href="/help">Browse the Help Center</Link>
        <Link href="/help/request">New support request</Link>
      </div>
      <PlatformSupport />
    </>
  );
}
