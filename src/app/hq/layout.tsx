import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { currentHqCeo } from "@/lib/hq/auth";
import { configured } from "@/lib/server";
import { HqShell } from "@/components/hq/hq-shell";
import "./hq.css";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Zenvio HQ",
  robots: { index: false, follow: false },
};

/**
 * HQ is a private owner console nested inside the existing authenticated app.
 * Every page below this layout is also authorized again by its data route, so
 * hiding the navigation is never the only control.
 */
export default async function HqLayout({ children }: { children: ReactNode }) {
  if (!configured()) redirect("/sign-in");
  const ceo = await currentHqCeo();
  if (!ceo) redirect("/admin");
  return (
    <div className="hq-root ds-root">
      <HqShell ceoName={ceo.name} />
      <main className="hq-main">{children}</main>
    </div>
  );
}
