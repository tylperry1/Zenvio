import { buildId } from "@/lib/build-version";

export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(
    { build: buildId() },
    {
      headers: {
        "Cache-Control": "no-store, max-age=0, must-revalidate",
        "X-Robots-Tag": "noindex, nofollow",
      },
    },
  );
}
