import { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";
import { adminSession } from "@/lib/admin";
import { checkSlug } from "@/lib/analytics/links";
import { ApiError, failure } from "@/lib/server";

export const dynamic = "force-dynamic";

/** PNG QR code for a tracked link, pointing at the first-party redirect. */
export async function GET(request: NextRequest) {
  try {
    await adminSession();
    const slug = checkSlug(request.nextUrl.searchParams.get("slug"));
    if (!slug.ok) throw new ApiError("Choose a link first.");
    const origin = process.env.NEXT_PUBLIC_APP_URL || request.nextUrl.origin;
    const target = new URL(`/l/${slug.value}`, origin).toString();
    const png = await QRCode.toBuffer(target, { type: "png", width: 512, margin: 2, errorCorrectionLevel: "M" });
    return new NextResponse(new Uint8Array(png), {
      headers: {
        "Content-Type": "image/png",
        "Content-Disposition": `inline; filename="${slug.value}.png"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return failure(error);
  }
}
