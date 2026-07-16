import { NextResponse } from "next/server";
import { withMilo } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const userId = new URL(req.url).searchParams.get("user") ?? "local";
  return withMilo((app) => ({ memories: app.memory.list(userId) }));
}

export async function DELETE(req: Request) {
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  const userId = searchParams.get("user") ?? "local";
  if (!id) {
    return NextResponse.json({ error: "id required" }, { status: 400 });
  }
  return withMilo((app) => ({ ok: app.memory.delete(id, userId) }));
}
