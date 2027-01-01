import { NextResponse } from "next/server";
import { assertSameOrigin } from "@/lib/auth";
import { allowLoginAttempt, clearLoginAttempts } from "@/lib/login-limit";
import { credentialProblems, createSession, validCredentials, SESSION_COOKIE, SESSION_SECONDS } from "@/lib/session";
export const runtime = "nodejs";
export async function POST(request: Request) {
  try { assertSameOrigin(request); } catch { return NextResponse.json({ error: "Request origin is not allowed." }, { status: 403 }); }
  const problems = credentialProblems();
  if (problems.length) {
    console.error(`Admin sign-in is disabled: ${problems.join("; ")}.`);
    return NextResponse.json({ error: "Admin access is not configured correctly. ADMIN_USERNAME, ADMIN_PASSWORD (at least 12 characters) and SESSION_SECRET (at least 32 characters) must be set on the server, followed by a redeploy or restart. The server logs name the exact problem." }, { status: 503 });
  }
  const address = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!await allowLoginAttempt(address)) return NextResponse.json({ error: "Too many sign-in attempts. Try again in 15 minutes." }, { status: 429, headers: { "Retry-After": "900" } });
  let body;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid sign-in request." }, { status: 400 }); }
  if (typeof body?.username !== "string" || typeof body?.password !== "string" || body.username.length > 100 || body.password.length > 1000 || !validCredentials(body.username, body.password)) return NextResponse.json({ error: "The username or password is incorrect." }, { status: 401 });
  await clearLoginAttempts(address);
  const response = NextResponse.json({ success: true });
  response.cookies.set(SESSION_COOKIE, createSession(body.username), { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: SESSION_SECONDS });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
