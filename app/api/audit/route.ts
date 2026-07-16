import { NextResponse } from "next/server";
import { getMiloApp, hasMiloApp } from "@/lib/milo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!hasMiloApp()) {
    return NextResponse.json(
      { error: "Milo runtime not started" },
      { status: 503 },
    );
  }
  const limit = Number(new URL(req.url).searchParams.get("limit") ?? 40);
  const app = getMiloApp();
  return NextResponse.json({ entries: app.audit.recent(limit) });
}
