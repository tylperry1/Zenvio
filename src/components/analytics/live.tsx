import { liveReport } from "@/lib/analytics/reports";
import { LiveFeed } from "./live-feed";
import { SectionNote } from "./ui";

export async function LiveSection() {
  const initial = await liveReport({});
  return (
    <>
      <SectionNote>
        Events are polled every 15 seconds while this tab is visible; no permanent database connection is opened per
        administrator. Message contents, tokens and payment details are never shown.
      </SectionNote>
      <LiveFeed initial={initial} />
    </>
  );
}
