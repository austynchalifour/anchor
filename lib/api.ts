import { NextResponse } from "next/server";
import { ensureMiloApp } from "@/lib/milo";
import type { MiloApp } from "@/src/app";

export async function withMilo<T>(
  fn: (app: MiloApp) => Promise<T> | T,
): Promise<NextResponse> {
  try {
    const app = await ensureMiloApp();
    const data = await fn(app);
    return NextResponse.json(data);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[milo api]", message);
    const status = message.includes("not started") ? 503 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
