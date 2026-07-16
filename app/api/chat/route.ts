import { NextResponse } from "next/server";
import { withMilo } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  const body = (await req.json()) as {
    text?: string;
    sessionId?: string;
    userId?: string;
  };
  const text = body.text?.trim();
  if (!text) {
    return NextResponse.json({ error: "text required" }, { status: 400 });
  }

  return withMilo(async (app) => {
    const result = await app.runtime.handleInbound(
      {
        channelId: "web",
        userId: body.userId ?? "local",
        text,
        timestamp: Date.now(),
      },
      body.sessionId,
    );
    return {
      sessionId: result.sessionId,
      reply: result.reply,
      steps: result.steps,
      proposalId: result.proposalId,
    };
  });
}
