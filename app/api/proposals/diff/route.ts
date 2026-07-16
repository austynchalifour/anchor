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
  const id = new URL(req.url).searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "id required" }, { status: 400 });
  }
  try {
    const app = getMiloApp();
    return NextResponse.json({ diff: app.selfImprove.readDiff(id) });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 404 },
    );
  }
}
