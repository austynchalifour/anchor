import { NextResponse } from "next/server";
import { withMilo } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return withMilo((app) => ({ proposals: app.selfImprove.list() }));
}

export async function POST(req: Request) {
  const body = (await req.json()) as {
    action?: "approve" | "reject";
    id?: string;
  };
  if (!body.id || !body.action) {
    return NextResponse.json(
      { error: "id and action required" },
      { status: 400 },
    );
  }
  return withMilo((app) => {
    if (body.action === "approve") {
      return app.selfImprove.approve(body.id!);
    }
    app.selfImprove.reject(body.id!);
    return { ok: true };
  });
}
