import { AppShell } from "@/components/app-shell";
import { ThemeBootScript } from "@/components/theme-boot";
import { cookies } from "next/headers";
import { NAV_GROUPS_COOKIE, parseNavGroupState } from "@/lib/nav-preferences";
export const dynamic = "force-dynamic";
export default async function Layout({ children }: { children: React.ReactNode }) {
  // The demo shares the shell, so it shares the saved group choices too.
  const navState = parseNavGroupState((await cookies()).get(NAV_GROUPS_COOKIE)?.value);
  return (
    <>
      <ThemeBootScript />
      <AppShell user={null} demo navState={navState}>
        {children}
      </AppShell>
    </>
  );
}
