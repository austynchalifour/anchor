import { withMilo } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const limit = Number(new URL(req.url).searchParams.get("limit") ?? 40);
  return withMilo((app) => ({ entries: app.audit.recent(limit) }));
}
