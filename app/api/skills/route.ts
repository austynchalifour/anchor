import { withMilo } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return withMilo((app) => ({
    skills: app.skills.list().map((s) => ({
      name: s.name,
      description: s.description,
      enabled: s.enabled,
      permissions: s.permissions,
      triggers: s.triggers,
    })),
  }));
}

export async function PATCH(req: Request) {
  const body = (await req.json()) as { name?: string; enabled?: boolean };
  if (!body.name || typeof body.enabled !== "boolean") {
    return Response.json({ error: "name and enabled required" }, { status: 400 });
  }
  return withMilo((app) => {
    app.skills.setEnabled(body.name!, body.enabled!);
    return { ok: true };
  });
}
