import { NextResponse } from "next/server";
import {
  getAnalyticsTimeSeries,
  getTopViewedFiles,
  getTopViewedTexts,
  type AnalyticsRange
} from "@/lib/analytics";
import { isSuperAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";

const ALLOWED_RANGES = new Set<AnalyticsRange>([
  "today",
  "7d",
  "30d",
  "90d",
  "custom"
]);

export async function GET(request: Request) {
  if (!(await isSuperAdmin())) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const url = new URL(request.url);
  const rawRange = url.searchParams.get("range") as AnalyticsRange | null;
  const range: AnalyticsRange =
    rawRange && ALLOWED_RANGES.has(rawRange) ? rawRange : "30d";
  const from = url.searchParams.get("from") ?? undefined;
  const to = url.searchParams.get("to") ?? undefined;

  try {
    const [series, topFiles, topNotes] = await Promise.all([
      getAnalyticsTimeSeries({ range, from, to }),
      getTopViewedFiles(6),
      getTopViewedTexts(6)
    ]);

    return NextResponse.json(
      {
        range,
        ...series,
        topFiles,
        topNotes
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("[analytics] timeseries failed", error);
    return NextResponse.json(
      { error: "Could not load analytics chart data." },
      { status: 500 }
    );
  }
}
