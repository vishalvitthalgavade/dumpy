import { NextResponse } from "next/server";
import {
  getAllContentAnalyticsMaps,
  getAnalyticsSummary,
  getCachedAnalyticsSummary,
  getRecentVisitors
} from "@/lib/analytics";
import { isSuperAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const live = url.searchParams.get("live") === "1";

  try {
    if (live) {
      if (!(await isSuperAdmin())) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      const [summary, maps, recentVisitors] = await Promise.all([
        getAnalyticsSummary(),
        getAllContentAnalyticsMaps(),
        getRecentVisitors(25)
      ]);
      return NextResponse.json(
        {
          summary,
          fileAnalytics: maps.files,
          textAnalytics: maps.texts,
          recentVisitors
        },
        {
          headers: {
            "Cache-Control": "no-store"
          }
        }
      );
    }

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
