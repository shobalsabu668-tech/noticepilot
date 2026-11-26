import { NextResponse } from "next/server";
import { getAiConfig } from "@/lib/ai/client";

export const dynamic = "force-dynamic";

export async function GET() {
  const { available, model } = getAiConfig();
  return NextResponse.json({
    available,
    model,
    demoMode: !available,
  });
}
