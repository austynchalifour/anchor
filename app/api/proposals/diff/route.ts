import { NextResponse } from "next/server";
import { withMilo } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "id required" }, { status: 400 });
  }
  return withMilo((app) => ({ diff: app.selfImprove.readDiff(id) }));
}
