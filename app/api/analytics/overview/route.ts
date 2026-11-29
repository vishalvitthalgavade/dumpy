import { NextResponse } from "next/server";
import { getCachedAnalyticsSummary } from "@/lib/analytics";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const summary = await getCachedAnalyticsSummary();
    return NextResponse.json(summary, {
      headers: {
        "Cache-Control": "s-maxage=30, stale-while-revalidate=60"
      }
    });
  } catch (error) {
    console.error("[analytics] overview failed", error);
    return NextResponse.json(
      { error: "Analytics temporarily unavailable." },
      { status: 500 }
    );
  }
}
