import crypto from "node:crypto";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function extractClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "unknown-ip";
}

export async function GET(request: Request) {
  const ip = extractClientIp(request);
  const userAgent = request.headers.get("user-agent") ?? "unknown-ua";
  const clientId = crypto
    .createHash("sha256")
    .update(`${ip}|${userAgent}`)
    .digest("hex")
    .slice(0, 24);

  return NextResponse.json(
    { clientId },
    { headers: { "Cache-Control": "no-store" } }
  );
}
