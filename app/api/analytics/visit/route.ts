import { NextResponse } from "next/server";
import { trackPublicVisit } from "@/lib/analytics";

export async function POST(request: Request) {
  const { path } = (await request.json().catch(() => ({}))) as { path?: string };

  try {
    await trackPublicVisit(path?.slice(0, 300) || "/");
  } catch (error) {
    console.error("[analytics] visit tracking failed", error);
  }

  return new NextResponse(null, { status: 204 });
}
