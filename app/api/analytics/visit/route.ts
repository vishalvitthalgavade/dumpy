import { after, NextResponse } from "next/server";
import {
  prepareVisitorContext,
  recordPreparedVisit,
  VISITOR_SESSION_COOKIE,
  VISITOR_SESSION_MAX_AGE
} from "@/lib/analytics";

export async function POST(request: Request) {
  const { path } = (await request.json().catch(() => ({}))) as { path?: string };
  const cleanPath = path?.slice(0, 300) || "/";

  let context: Awaited<ReturnType<typeof prepareVisitorContext>> | null = null;
  try {
    context = await prepareVisitorContext(cleanPath);
    after(async () => {
      try {
        if (context) {
          await recordPreparedVisit(context);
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
