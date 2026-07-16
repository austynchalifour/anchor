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
  return NextResponse.json({
    skills: app.skills.list().map((s) => ({
      name: s.name,
      description: s.description,
      enabled: s.enabled,
      permissions: s.permissions,
      triggers: s.triggers,
    })),
  });
}

export async function PATCH(req: Request) {
  if (!hasMiloApp()) {
    return NextResponse.json(
      { error: "Milo runtime not started" },
      { status: 503 },
    );
  }
  const body = (await req.json()) as { name?: string; enabled?: boolean };
  if (!body.name || typeof body.enabled !== "boolean") {
    return NextResponse.json({ error: "name and enabled required" }, { status: 400 });
  }
  const app = getMiloApp();
  app.skills.setEnabled(body.name, body.enabled);
  return NextResponse.json({ ok: true });
}
