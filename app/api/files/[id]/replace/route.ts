import { del } from "@vercel/blob";
import { revalidatePath, revalidateTag } from "next/cache";
import { after, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import {
  getSiteSettings,
  isValidUuid,
  logAdminActivity,
  replaceStoredFileContent
} from "@/lib/db";
import { getClientIpHash } from "@/lib/rate-limit";
import { sanitizeFileName, validateUploadFile } from "@/lib/security";

export async function POST(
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
    const [formData, settings] = await Promise.all([
      request.formData(),
      getSiteSettings()
    ]);

    const uploaded = formData.get("file");
    if (!(uploaded instanceof File)) {
      return NextResponse.json(
        { error: "Choose a replacement file." },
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
    const { previousBlobUrl, file } = await replaceStoredFileContent({
      id,
      fileName,
      mimeType: uploaded.type || "application/octet-stream",
      sizeBytes: uploaded.size,
      data
    });

    if (!file) {
      return NextResponse.json({ error: "File not found." }, { status: 404 });
    }

    if (previousBlobUrl && process.env.BLOB_READ_WRITE_TOKEN) {
      after(async () => {
        await del(previousBlobUrl).catch(() => undefined);
      });
    }

    await logAdminActivity({
      action: "file_replace",
      targetType: "file",
      targetId: file.id,
      summary: `Replaced file content for "${file.title}" with ${file.fileName}`,
      actor: settings.adminDisplayName,
      ipHash: getClientIpHash(request.headers)
    });

    revalidateTag("files", { expire: 0 });
    revalidatePath("/");
    revalidatePath("/admin");
    revalidatePath(`/files/${id}`);
    revalidatePath(`/admin/files/${id}/edit`);

    return NextResponse.json({ file });
  } catch (error) {
    console.error("[admin] file replace failed", error);
    return NextResponse.json(
      { error: "Could not replace file." },
      { status: 500 }
    );
  }
}
