import { del } from "@vercel/blob";
import { revalidatePath, revalidateTag } from "next/cache";
import { after, NextResponse } from "next/server";
import {
  isBotRequest,
  prepareVisitorContext,
  recordPreparedVisit,
  VISITOR_SESSION_COOKIE,
  VISITOR_SESSION_MAX_AGE
} from "@/lib/analytics";
import { requireAdmin } from "@/lib/auth";
import {
  deleteFileReturning,
  getFile,
  getSiteSettings,
  incrementFileDownloadCount,
  isValidUuid,
  logAdminActivity
} from "@/lib/db";
import { getClientIpHash } from "@/lib/rate-limit";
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

function parseByteRange(rangeHeader: string, totalLength: number) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) return null;

  const startRaw = match[1];
  const endRaw = match[2];

  if (!startRaw && !endRaw) return null;

  let start: number;
  let end: number;

  if (!startRaw) {
    const suffixLength = Number(endRaw);
    if (!Number.isFinite(suffixLength) || suffixLength <= 0) return null;
    start = Math.max(totalLength - suffixLength, 0);
    end = totalLength - 1;
  } else {
    start = Number(startRaw);
    end = endRaw ? Number(endRaw) : totalLength - 1;
  }

  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    end < start ||
    start >= totalLength
  ) {
    return null;
  }

  return {
    start,
    end: Math.min(end, totalLength - 1)
  };
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  if (!isValidUuid(id)) {
    return NextResponse.json({ error: "File not found" }, { status: 404 });
  }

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
  if (
    !request.headers.has("range") &&
    !rawText &&
    !isBotRequest(request.headers.get("user-agent"))
  ) {
    try {
      visitContext = await prepareVisitorContext(
        `/api/files/${id}${download ? "?download=1" : ""}`
      );
      after(async () => {
        try {
          if (download) {
            await incrementFileDownloadCount(id);
            revalidateTag("files", { expire: 0 });
          }
          if (visitContext) {
            await recordPreparedVisit(visitContext, {
              eventType: download ? "download" : "view"
            });
            revalidateTag("analytics", { expire: 0 });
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
    if (download) {
      const blobDownloadUrl = new URL(file.blob_url);
      blobDownloadUrl.searchParams.set("download", "1");
      return attachVisitorCookie(NextResponse.redirect(blobDownloadUrl.toString(), 302));
    }

    if (!canInline) {
      return attachVisitorCookie(NextResponse.redirect(file.blob_url, 302));
    }

    const range = request.headers.get("range");
    const ifRange = request.headers.get("if-range");
    let upstream: Response;
    try {
      upstream = await fetch(file.blob_url, {
        headers: {
          ...(range ? { range } : {}),
          ...(ifRange ? { "if-range": ifRange } : {})
        },
        signal: AbortSignal.timeout(25000)
      });
    } catch {
      return NextResponse.json(
        { error: "Upstream storage timed out. Please retry." },
        { status: 504 }
      );
    }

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

  const etag = `"${id}-${file.data.length}"`;
  if (request.headers.get("if-none-match") === etag) {
    return attachVisitorCookie(
      new NextResponse(null, {
        status: 304,
        headers: {
          ETag: etag,
          "Cache-Control": "public, max-age=60, stale-while-revalidate=300"
        }
      })
    );
  }

  const rangeHeader = request.headers.get("range");
  if (rangeHeader) {
    const range = parseByteRange(rangeHeader, file.data.length);
    if (!range) {
      return new NextResponse(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${file.data.length}` }
      });
    }

    const chunk = file.data.subarray(range.start, range.end + 1);
    return attachVisitorCookie(
      new NextResponse(new Uint8Array(chunk), {
        status: 206,
        headers: {
          "Content-Type": contentType,
          "Content-Disposition": `${disposition}; filename*=UTF-8''${encodeURIComponent(file.file_name)}`,
          "Content-Range": `bytes ${range.start}-${range.end}/${file.data.length}`,
          "Content-Length": String(chunk.length),
          "Accept-Ranges": "bytes",
          ETag: etag,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "public, max-age=60, stale-while-revalidate=300"
        }
      })
    );
  }

  return attachVisitorCookie(
    new NextResponse(new Uint8Array(file.data), {
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `${disposition}; filename*=UTF-8''${encodeURIComponent(file.file_name)}`,
        "Content-Length": String(file.data.length),
        "Accept-Ranges": "bytes",
        ETag: etag,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "public, max-age=60, stale-while-revalidate=300"
      }
    })
  );
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdmin();
  } catch {
    return NextResponse.json(
      { error: "Admin session expired. Please sign in again." },
      { status: 401 }
    );
  }

  const { id } = await params;
  if (!isValidUuid(id)) {
    return NextResponse.json({ error: "File not found" }, { status: 404 });
  }

  try {
    const [deleted, settings] = await Promise.all([
      deleteFileReturning(id),
      getSiteSettings().catch(() => null)
    ]);
    if (!deleted) {
      return NextResponse.json({ error: "File not found" }, { status: 404 });
    }

    if (deleted.blobUrl && process.env.BLOB_READ_WRITE_TOKEN) {
      const blobUrl = deleted.blobUrl;
      after(async () => {
        try {
          await del(blobUrl);
        } catch (error) {
          console.error("[admin] background blob delete failed", error);
        }
      });
    }

    await logAdminActivity({
      action: "file_delete",
      targetType: "file",
      targetId: id,
      summary: `Deleted file "${deleted.title}"`,
      actor: settings?.adminDisplayName ?? "Admin",
      ipHash: getClientIpHash(request.headers)
    });

    revalidateTag("files", { expire: 0 });
    revalidatePath("/");
    revalidatePath("/admin");

    return NextResponse.json({ ok: true, id, sizeBytes: deleted.sizeBytes });
  } catch (error) {
    console.error("[admin] delete file failed", error);
    return NextResponse.json(
      { error: "Could not delete file. Please try again." },
      { status: 500 }
    );
  }
}
