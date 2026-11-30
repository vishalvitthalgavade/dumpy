import { revalidateTag } from "next/cache";
import { after, NextResponse } from "next/server";
import {
  isBotRequest,
  isPrivateOrLocalIp,
  prepareVisitorContext,
  recordPreparedVisit,
  resolveVisitorGeoFallback,
  VISITOR_SESSION_COOKIE,
  VISITOR_SESSION_MAX_AGE
} from "@/lib/analytics";
import { checkRateLimit, getClientIpHash } from "@/lib/rate-limit";

export async function POST(request: Request) {
  if (isBotRequest(request.headers.get("user-agent"))) {
    return new NextResponse(null, { status: 204 });
  }

  const ipHash = getClientIpHash(request.headers);
  const limit = checkRateLimit(`visit:${ipHash}`, 180, 60 * 1000);
  if (!limit.allowed) {
    return new NextResponse(null, { status: 429 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    path?: string;
    heartbeat?: boolean;
    timezone?: string;
    utcOffset?: string;
    language?: string;
    screenSize?: string;
    referrer?: string;
  };
  const cleanPath = body.path?.slice(0, 300) || "/";
  const heartbeat = Boolean(body.heartbeat);

  let context: Awaited<ReturnType<typeof prepareVisitorContext>> | null = null;
  try {
    context = await prepareVisitorContext(cleanPath, {
      timezone: body.timezone,
      utcOffset: body.utcOffset,
      language: body.language,
      screenSize: body.screenSize,
      referrer: body.referrer
    });
    if (context) {
      await recordPreparedVisit(context, { heartbeat });
      const needsGeoFallback =
        !context.location && !isPrivateOrLocalIp(context.ipAddress);

      if (!heartbeat || needsGeoFallback) {
        const visitorKey = context.visitorKey;
        const ipAddress = context.ipAddress;
        after(async () => {
          if (needsGeoFallback) {
            await resolveVisitorGeoFallback(visitorKey, ipAddress).catch(
              () => undefined
            );
          }
          if (!heartbeat) {
            try {
              revalidateTag("analytics", { expire: 0 });
            } catch {
              // Ignore cache revalidation failures
            }
          }
        });
      }
    }
  } catch (error) {
    console.error("[analytics] failed to record visit", error);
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
