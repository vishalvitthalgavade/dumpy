import { revalidatePath, revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import {
  createFile,
  getSiteSettings,
  logAdminActivity
} from "@/lib/db";
import { checkRateLimit, getClientIpHash } from "@/lib/rate-limit";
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
  } catch {
    return NextResponse.json(
      { error: "Admin session expired. Please sign in again." },
      { status: 401 }
    );
  }

  const ipHash = getClientIpHash(request.headers);
  const limit = checkRateLimit(`upload:${ipHash}`, 40, 60 * 1000);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many uploads. Please wait a moment." },
      { status: 429 }
    );
  }

  try {
    const [formData, settings] = await Promise.all([
      request.formData(),
      getSiteSettings()
    ]);

    const uploaded = formData.get("file");
    const rawTitle = sanitizeTextInput(String(formData.get("title") ?? ""), 140);
    const description = sanitizeTextInput(
      String(formData.get("description") ?? ""),
      400
    );
    const category = normalizeCategory(String(formData.get("category") ?? ""));
    const tags = normalizeTags(String(formData.get("tags") ?? ""));

    if (!(uploaded instanceof File)) {
      return NextResponse.json(
        { error: "Please choose a file to upload." },
        { status: 400 }
      );
    }

    const fileName = sanitizeFileName(uploaded.name);
    const maxDbMb = Math.min(10, settings.maxUploadMb);
    const validation = validateUploadFile({
      fileName,
      mimeType: uploaded.type || "application/octet-stream",
      sizeBytes: uploaded.size,
      maxUploadMb: maxDbMb,
      allowedExtensions: settings.allowedExtensions
    });

    if (!validation.ok) {
      return NextResponse.json(
        { error: validation.error },
        { status: validation.status }
      );
    }

    const data = Buffer.from(await uploaded.arrayBuffer());
    const created = await createFile({
      title: rawTitle || titleFromFileName(fileName),
      fileName,
      mimeType: uploaded.type || "application/octet-stream",
      sizeBytes: uploaded.size,
      description,
      category,
      tags,
      data
    });

    if (!created) {
      throw new Error("The file metadata could not be saved.");
    }

    await logAdminActivity({
      action: "file_upload",
      targetType: "file",
      targetId: created.id,
      summary: `Uploaded file "${created.title}" (${created.fileName})`,
      actor: settings.adminDisplayName,
      ipHash
    });

    revalidateTag("files", { expire: 0 });
    revalidatePath("/");
    revalidatePath("/admin");

    return NextResponse.json({ id: created.id, file: created });
  } catch (error) {
    console.error("[upload] Could not save file to database", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Could not save the uploaded file."
      },
      { status: 500 }
    );
  }
}
