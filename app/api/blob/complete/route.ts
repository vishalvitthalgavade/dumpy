import { del, head } from "@vercel/blob";
import { revalidatePath, revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { createFile, getSiteSettings, logAdminActivity } from "@/lib/db";
import { getClientIpHash } from "@/lib/rate-limit";
import {
  normalizeCategory,
  normalizeTags,
  sanitizeFileName,
  sanitizeTextInput,
  validateUploadFile
} from "@/lib/security";

function titleFromFileName(fileName: string) {
  const lastDot = fileName.lastIndexOf(".");
  return lastDot > 0 ? fileName.slice(0, lastDot) : fileName;
}

export async function POST(request: Request) {
  try {
    await requireAdmin();
    const [body, settings] = await Promise.all([
      request.json() as Promise<{
        url?: unknown;
        fileName?: unknown;
        title?: unknown;
        description?: unknown;
        category?: unknown;
        tags?: unknown;
      }>,
      getSiteSettings()
    ]);

    const url = typeof body.url === "string" ? body.url : "";
    const fileName = sanitizeFileName(
      typeof body.fileName === "string" ? body.fileName : ""
    );
    const title = sanitizeTextInput(
      typeof body.title === "string" ? body.title : "",
      140
    );
    const description = sanitizeTextInput(
      typeof body.description === "string" ? body.description : "",
      400
    );
    const category = normalizeCategory(
      typeof body.category === "string" ? body.category : ""
    );
    const tags = normalizeTags(body.tags);

    let blobUrl: URL;
    try {
      blobUrl = new URL(url);
    } catch {
      return NextResponse.json(
        { error: "The uploaded file could not be verified." },
        { status: 400 }
      );
    }
    if (
      blobUrl.protocol !== "https:" ||
      !blobUrl.hostname.endsWith(".public.blob.vercel-storage.com")
    ) {
      return NextResponse.json(
        { error: "The uploaded file could not be verified." },
        { status: 400 }
      );
    }

    const metadata = await head(url);
    const validation = validateUploadFile({
      fileName,
      mimeType: metadata.contentType || "application/octet-stream",
      sizeBytes: metadata.size,
      maxUploadMb: Math.max(settings.maxUploadMb, 200),
      allowedExtensions: settings.allowedExtensions
    });

    if (!validation.ok) {
      await del(url).catch(() => undefined);
      return NextResponse.json(
        { error: validation.error },
        { status: validation.status }
      );
    }

    let created: Awaited<ReturnType<typeof createFile>> = null;
    try {
      created = await createFile({
        title: title || titleFromFileName(fileName),
        fileName,
        mimeType: metadata.contentType || "application/octet-stream",
        sizeBytes: metadata.size,
        description,
        category,
        tags,
        blobUrl: url
      });
    } catch (error) {
      await del(url).catch((cleanupError) =>
        console.error("[upload] orphan cleanup failed", cleanupError)
      );
      throw error;
    }
    if (!created) throw new Error("The file metadata could not be saved.");

    await logAdminActivity({
      action: "file_upload",
      targetType: "file",
      targetId: created.id,
      summary: `Uploaded file "${created.title}" (${created.fileName})`,
      actor: settings.adminDisplayName,
      ipHash: getClientIpHash(request.headers)
    });

    revalidateTag("files", { expire: 0 });
    revalidatePath("/");
    revalidatePath("/admin");
    return NextResponse.json({ id: created.id, file: created });
  } catch (error) {
    console.error("[upload] Could not finalize uploaded file", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Could not save the uploaded file."
      },
      { status: 400 }
    );
  }
}
