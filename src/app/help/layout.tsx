import "./help.css";
import type { ReactNode } from "react";

/**
 * Help Center stylesheet boundary. Each page composes the public header and
 * footer itself, matching the other public marketing pages, so navigation
 * treatment and test expectations stay identical.
 */
export default function HelpLayout({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
