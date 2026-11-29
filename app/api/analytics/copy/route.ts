import { revalidateTag } from "next/cache";
import { after, NextResponse } from "next/server";
import {
  prepareVisitorContext,
  recordPreparedVisit
} from "@/lib/analytics";
import { incrementTextCopyCount, isValidUuid } from "@/lib/db";
import { checkRateLimit, getClientIpHash } from "@/lib/rate-limit";

export async function POST(request: Request) {
  const ipHash = getClientIpHash(request.headers);
  const limit = checkRateLimit(`copy:${ipHash}`, 90, 60 * 1000);
  if (!limit.allowed) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    id?: string;
    type?: "note" | "file";
  };
  const id = typeof body.id === "string" ? body.id : "";
  const type = body.type === "file" ? "file" : "note";

  if (!isValidUuid(id)) {
    return NextResponse.json({ error: "Invalid resource id" }, { status: 400 });
  }

  const path = type === "file" ? `/files/${id}` : `/texts/${id}`;
  let context: Awaited<ReturnType<typeof prepareVisitorContext>> | null = null;
  try {
    context = await prepareVisitorContext(path);
    after(async () => {
      try {
        if (type === "note") {
          await incrementTextCopyCount(id);
        }
        if (context) {
          await recordPreparedVisit(context, { eventType: "copy" });
        }
        revalidateTag("analytics", { expire: 0 });
        revalidateTag("texts", { expire: 0 });
      } catch (error) {
        console.error("[analytics] copy tracking failed", error);
      }
    });
  } catch (error) {
    console.error("[analytics] failed to prepare copy context", error);
  }

  return new NextResponse(null, { status: 204 });
}
