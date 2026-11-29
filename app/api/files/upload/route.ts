import { revalidatePath, revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { createFile } from "@/lib/db";

const MAX_DB_FILE_SIZE = 10 * 1024 * 1024;

function titleFromFileName(fileName: string) {
  const lastDot = fileName.lastIndexOf(".");
  return lastDot > 0 ? fileName.slice(0, lastDot) : fileName;
}

function sanitizeFileName(rawName: string) {
  const base = rawName.split(/[\\/]/).pop()?.trim() ?? "";
  return base.replace(/[\u0000-\u001f]/g, "").slice(0, 255);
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

  try {
    const formData = await request.formData();
    const uploaded = formData.get("file");
    const rawTitle = String(formData.get("title") ?? "").trim();

    if (!(uploaded instanceof File)) {
      return NextResponse.json(
        { error: "Please choose a file to upload." },
        { status: 400 }
      );
    }

    const fileName = sanitizeFileName(uploaded.name);
    if (!fileName) {
      return NextResponse.json(
        { error: "Choose a file with a valid filename." },
        { status: 400 }
      );
    }

    if (uploaded.size <= 0) {
      return NextResponse.json(
        { error: "Cannot upload an empty file." },
        { status: 400 }
      );
    }

    if (uploaded.size > MAX_DB_FILE_SIZE) {
      return NextResponse.json(
        { error: "Database uploads are limited to 10 MB per file." },
        { status: 413 }
      );
    }

    const data = Buffer.from(await uploaded.arrayBuffer());
    const created = await createFile({
      title: rawTitle || titleFromFileName(fileName),
      fileName,
      mimeType: uploaded.type || "application/octet-stream",
      sizeBytes: uploaded.size,
      data
    });

    if (!created) {
      throw new Error("The file metadata could not be saved.");
    }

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
