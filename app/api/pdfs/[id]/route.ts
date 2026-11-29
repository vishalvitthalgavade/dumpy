import { after, NextRequest, NextResponse } from "next/server";
import {
  prepareVisitorContext,
  recordPreparedVisit,
  VISITOR_SESSION_COOKIE,
  VISITOR_SESSION_MAX_AGE
} from "@/lib/analytics";
import { getPdfFile, isValidUuid } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  if (!isValidUuid(id)) {
    return new NextResponse("PDF not found.", { status: 404 });
  }

  const pdf = await getPdfFile(id);
  if (!pdf) {
    return new NextResponse("PDF not found.", { status: 404 });
  }

  const disposition = request.nextUrl.searchParams.has("download")
    ? "attachment"
    : "inline";
  const analyticsPath =
    disposition === "attachment" ? `/api/pdfs/${id}?download=1` : `/api/pdfs/${id}`;

  let visitContext: Awaited<ReturnType<typeof prepareVisitorContext>> | null = null;
  try {
    visitContext = await prepareVisitorContext(analyticsPath);
    after(async () => {
      try {
        if (visitContext) {
          await recordPreparedVisit(visitContext);
        }
      } catch (error) {
        console.error("[analytics] pdf view tracking failed", error);
      }
    });
  } catch (error) {
    console.error("[analytics] failed to prepare pdf visit", error);
  }

  const response = new NextResponse(new Uint8Array(pdf.data), {
    headers: {
      "Content-Type": pdf.mime_type,
      "Content-Length": String(pdf.data.length),
      "Content-Disposition": `${disposition}; filename="${encodeURIComponent(
        pdf.file_name
      )}"`,
      "Cache-Control": "public, max-age=60"
    }
  });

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
}
