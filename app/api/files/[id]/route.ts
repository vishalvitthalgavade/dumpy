import { after, NextResponse } from "next/server";
import { getFile } from "@/lib/db";
import {
  prepareVisitorContext,
  recordPreparedVisit,
  VISITOR_SESSION_COOKIE,
  VISITOR_SESSION_MAX_AGE
} from "@/lib/analytics";
import { isTextFile } from "@/lib/text-files";

export const dynamic = "force-dynamic";

const INLINE_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "audio/mpeg",
  "audio/wav",
  "audio/ogg",
  "video/mp4",
  "video/webm",
  "text/plain",
  "text/markdown",
  "text/csv",
  "text/xml",
  "application/json",
  "application/xml",
  "application/javascript"
]);

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const file = await getFile(id);
  if (!file) {
    return NextResponse.json({ error: "File not found" }, { status: 404 });
  }

  const url = new URL(request.url);
  const download = url.searchParams.get("download") === "1";
  const rawText = url.searchParams.get("raw") === "1";
  const textLike = isTextFile(file.file_name, file.mime_type);
  const canInline = INLINE_TYPES.has(file.mime_type) || textLike;
  const disposition = !download && canInline ? "inline" : "attachment";

  let visitContext: Awaited<ReturnType<typeof prepareVisitorContext>> | null = null;
  if (!request.headers.has("range") && !rawText) {
    try {
      visitContext = await prepareVisitorContext(
        `/api/files/${id}${download ? "?download=1" : ""}`
      );
      after(async () => {
        try {
          if (visitContext) {
            await recordPreparedVisit(visitContext);
          }
        } catch (error) {
          console.error("[analytics] file view tracking failed", error);
        }
      });
    } catch (error) {
      console.error("[analytics] failed to prepare visit context", error);
    }
  }

  const attachVisitorCookie = (response: NextResponse) => {
    if (visitContext?.isNewSession) {
      response.cookies.set(VISITOR_SESSION_COOKIE, visitContext.sessionId, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: VISITOR_SESSION_MAX_AGE
      });
    }
    return response;
  };

  if (file.blob_url) {
    if (download || !canInline) {
      return attachVisitorCookie(NextResponse.redirect(file.blob_url, 302));
    }

    // Stream media from Blob with byte ranges so PDF/video viewers can seek
    // without loading the entire file into the function or database.
    const range = request.headers.get("range");
    const ifRange = request.headers.get("if-range");
    const upstream = await fetch(file.blob_url, {
      headers: {
        ...(range ? { range } : {}),
        ...(ifRange ? { "if-range": ifRange } : {})
      }
    });
    if (!upstream.ok && upstream.status !== 206) {
      return NextResponse.json(
        { error: "File could not be opened." },
        { status: upstream.status }
      );
    }
    const responseHeaders = new Headers({
      "Content-Type":
        rawText || (textLike && !file.mime_type.startsWith("text/html"))
          ? "text/plain; charset=utf-8"
          : file.mime_type,
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(file.file_name)}`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400"
    });
    for (const name of [
      "content-length",
      "content-range",
      "accept-ranges",
      "etag",
      "last-modified"
    ]) {
      const value = upstream.headers.get(name);
      if (value) responseHeaders.set(name, value);
    }
    return attachVisitorCookie(
      new NextResponse(upstream.body, {
        status: upstream.status,
        headers: responseHeaders
      })
    );
  }

  if (!file.data) {
    return NextResponse.json({ error: "File not found" }, { status: 404 });
  }

  const contentType =
    rawText || (textLike && file.mime_type !== "text/html")
      ? "text/plain; charset=utf-8"
      : file.mime_type || "application/octet-stream";

  return attachVisitorCookie(
    new NextResponse(new Uint8Array(file.data), {
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `${disposition}; filename*=UTF-8''${encodeURIComponent(file.file_name)}`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "public, max-age=300, stale-while-revalidate=3600"
      }
    })
  );
}
