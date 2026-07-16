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
  const userId = new URL(req.url).searchParams.get("user") ?? "local";
  const app = getMiloApp();
  return NextResponse.json({ memories: app.memory.list(userId) });
}

export async function DELETE(req: Request) {
  if (!hasMiloApp()) {
    return NextResponse.json(
      { error: "Milo runtime not started" },
      { status: 503 },
    );
  }
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  const userId = searchParams.get("user") ?? "local";
  if (!id) {
    return NextResponse.json({ error: "id required" }, { status: 400 });
  }
  const app = getMiloApp();
  return NextResponse.json({ ok: app.memory.delete(id, userId) });
}
