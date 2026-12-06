import Link from "next/link";
import { Icon } from "@/components/icons";
import { helpTopics, type HelpTopic } from "@/lib/help/links";

/**
 * Small, consistent contextual help link next to a product control.
 * It is a plain link — never a popup — and carries the current page so the
 * article can suggest related reading.
 */
export function HelpLink({
  topic,
  from = "",
  label,
  className = "",
}: {
  topic: HelpTopic;
  from?: string;
  label?: string;
  className?: string;
}) {
  const target = helpTopics[topic];
  if (!target) return null;
  const href = from ? `${target.href}?from=${encodeURIComponent(from)}` : target.href;
  return (
    <Link className={`zhc-inline-help ${className}`.trim()} href={href} title={target.label}>
      <Icon name="file" size={14} />
      {label || "Help"}
      <span className="zhc-sr-only"> — {target.label}</span>
    </Link>
  );
}
