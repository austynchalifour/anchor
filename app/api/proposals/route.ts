import { NextResponse } from "next/server";
import { getMiloApp, hasMiloApp } from "@/lib/milo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  if (!hasMiloApp()) {
    return NextResponse.json(
      { error: "Milo runtime not started" },
      { status: 503 },
    );
  }
  const app = getMiloApp();
  return NextResponse.json({ proposals: app.selfImprove.list() });
}

export async function POST(req: Request) {
  if (!hasMiloApp()) {
    return NextResponse.json(
      { error: "Milo runtime not started" },
      { status: 503 },
    );
  }
  const body = (await req.json()) as {
    action?: "approve" | "reject";
    id?: string;
  };
  if (!body.id || !body.action) {
    return NextResponse.json({ error: "id and action required" }, { status: 400 });
  }
  const app = getMiloApp();
  if (body.action === "approve") {
    const result = app.selfImprove.approve(body.id);
    return NextResponse.json(result);
  }
  app.selfImprove.reject(body.id);
  return NextResponse.json({ ok: true });
}
