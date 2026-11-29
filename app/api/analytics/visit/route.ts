import { revalidateTag } from "next/cache";
import { after, NextResponse } from "next/server";
import {
  prepareVisitorContext,
  recordPreparedVisit,
  VISITOR_SESSION_COOKIE,
  VISITOR_SESSION_MAX_AGE
} from "@/lib/analytics";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as {
    path?: string;
    heartbeat?: boolean;
  };
  const cleanPath = body.path?.slice(0, 300) || "/";
  const heartbeat = Boolean(body.heartbeat);

  let context: Awaited<ReturnType<typeof prepareVisitorContext>> | null = null;
  try {
    context = await prepareVisitorContext(cleanPath);
    after(async () => {
      try {
        if (context) {
          await recordPreparedVisit(context, { heartbeat });
          if (!heartbeat) {
            revalidateTag("analytics", { expire: 0 });
          }
        }
      } catch (error) {
        console.error("[analytics] visit tracking failed", error);
      }
    });
  } catch (error) {
    console.error("[analytics] failed to prepare visit context", error);
  }

  const response = new NextResponse(null, { status: 204 });
  if (context?.isNewSession) {
    response.cookies.set(VISITOR_SESSION_COOKIE, context.sessionId, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: VISITOR_SESSION_MAX_AGE
    });
  }
  return response;
}
