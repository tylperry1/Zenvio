import { AppShell } from "@/components/app-shell";
import { shellSession } from "@/lib/shell-session";
import { cookies } from "next/headers";
import { NAV_GROUPS_COOKIE, parseNavGroupState } from "@/lib/nav-preferences";
export const dynamic = "force-dynamic";
export default async function Layout({ children }: { children: React.ReactNode }) {
  const { user, admin, jobs, marketplace, role, features } = await shellSession();
  // The saved group state comes from the request, so the first paint is right.
  const navState = parseNavGroupState((await cookies()).get(NAV_GROUPS_COOKIE)?.value);
  // Theme boot/provider are mounted in the root layout for signed-in users.
  return (
    <AppShell user={user} admin={admin} jobs={jobs} marketplace={marketplace} role={role} features={features} navState={navState}>
      {children}
    </AppShell>
  );
}
