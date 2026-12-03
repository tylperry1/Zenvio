export async function GET() {
  // Liveness only. Version, environment and configuration state stay behind admin auth.
  return Response.json(
    { status: "ok" },
    { headers: { "Cache-Control": "no-store" } },
  );
}
