import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { publicCsp, strictCsp } from "./lib/csp";

const PUBLIC_CSP = publicCsp();

// Only dynamically rendered consoles can receive a per-request nonce. Prerendered
// marketing pages keep the public policy (their flight payload is inlined at build).
function nonceSurface(path: string) {
  return (
    path === "/app" ||
    path.startsWith("/app/") ||
    path === "/admin" ||
    path.startsWith("/admin/")
  );
}

// Sessions are host-only. Keep production navigation and OAuth on one host.
export async function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const strict = nonceSurface(path);
  const nonce = strict ? randomBytes(16).toString("base64") : "";
  const csp = strict ? strictCsp(nonce) : PUBLIC_CSP;

  const withCsp = <T extends NextResponse>(response: T, policy = PUBLIC_CSP) => {
    response.headers.set("Content-Security-Policy", policy);
    return response;
  };

  // Next reads the request's CSP header and stamps its own scripts with the nonce.
  let requestHeaders: Headers | null = null;
  if (strict) {
    requestHeaders = new Headers(request.headers);
    requestHeaders.set("x-nonce", nonce);
    requestHeaders.set("Content-Security-Policy", csp);
  }
  const render = () =>
    NextResponse.next(
      requestHeaders ? { request: { headers: requestHeaders } } : undefined,
    );

  if(!path.startsWith("/api/support")&&!path.startsWith("/api/auth")&&!path.startsWith("/admin")&&!path.startsWith("/api/admin")&&!["/sign-in","/maintenance","/support"].includes(path)&&!path.includes("webhook")&&!path.startsWith("/api/owner")&&!/\.[a-z0-9]+$/i.test(path)){
   const {launchControls}=await import("./lib/launch-controls"),controls=await launchControls();
   if(controls.maintenance){const {getAuth}=await import("./lib/auth"),me=await getAuth().api.getSession({headers:request.headers});const {getPool}=await import("./lib/db");const admin=me&&(await getPool().query("SELECT 1 FROM private.platform_roles WHERE user_id=$1 AND enabled",[me.user.id])).rowCount;if(!admin)return path.startsWith("/api/")?withCsp(NextResponse.json({error:"Zenvio is undergoing maintenance."},{status:503,headers:{"Retry-After":"300"}})):withCsp(NextResponse.rewrite(new URL("/maintenance",request.url),{status:503}));}
   const feature=path.startsWith("/app/smart-cards")||path.startsWith("/app/identity")||path.startsWith("/api/smart-profiles")||path.startsWith("/api/nfc")?"smartCards":path.startsWith("/app/growth")||path.startsWith("/api/growth")?"growth":path.startsWith("/app/assistant")||path.startsWith("/api/assistant")?"assistant":null;
   if(feature&&!controls.features[feature])return path.startsWith("/api/")?withCsp(NextResponse.json({error:"This feature is not available."},{status:404})):withCsp(NextResponse.redirect(new URL("/app",request.url)));
  }
  if (process.env.VERCEL_ENV !== "production") return withCsp(render(), strict ? csp : PUBLIC_CSP);
  const host = request.nextUrl.hostname;
  if (host !== "www.gozenvio.com" && host !== "zenzio-two.vercel.app") {
    return withCsp(render(), strict ? csp : PUBLIC_CSP);
  }
  const target = request.nextUrl.clone();
  target.protocol = "https:";
  target.hostname = "gozenvio.com";
  target.port = "";
  return withCsp(NextResponse.redirect(target, 307));
}

export const config = { runtime: "nodejs", matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
