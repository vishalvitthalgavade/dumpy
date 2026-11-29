import { NextResponse } from "next/server";
import { getCachedTextAnalytics } from "@/lib/analytics";
import { isValidUuid } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  if (!isValidUuid(id)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  try {
    const analytics = await getCachedTextAnalytics(id);
    return NextResponse.json(analytics, {
      headers: {
        "Cache-Control": "s-maxage=30, stale-while-revalidate=60"
      }
    });
  } catch (error) {
    console.error("[analytics] text stats failed", error);
    return NextResponse.json(
      { error: "Analytics temporarily unavailable." },
      { status: 500 }
    );
  }
}
