import { revalidatePath, revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import {
  deleteTextEntryReturning,
  duplicateTextEntry,
  getSiteSettings,
  isValidUuid,
  logAdminActivity,
  updateTextEntry
} from "@/lib/db";
import { getClientIpHash } from "@/lib/rate-limit";
import {
  normalizeCategory,
  normalizeTags,
  sanitizeTextInput
} from "@/lib/security";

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
    return NextResponse.json({ error: "Note not found" }, { status: 404 });
  }

  try {
    const [duplicated, settings] = await Promise.all([
      duplicateTextEntry(id),
      getSiteSettings().catch(() => null)
    ]);

    if (!duplicated) {
      return NextResponse.json({ error: "Note not found" }, { status: 404 });
    }

    await logAdminActivity({
      action: "note_duplicate",
      targetType: "note",
      targetId: duplicated.id,
      summary: `Duplicated note "${duplicated.title}"`,
      actor: settings?.adminDisplayName ?? "Admin",
      ipHash: getClientIpHash(request.headers)
    });

    revalidateTag("texts", { expire: 0 });
    revalidatePath("/");
    revalidatePath("/admin");

    return NextResponse.json({ entry: duplicated });
  } catch (error) {
    console.error("[admin] duplicate note failed", error);
    return NextResponse.json(
      { error: "Could not duplicate note." },
      { status: 500 }
    );
  }
}

export async function PATCH(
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
    return NextResponse.json({ error: "Note not found" }, { status: 404 });
  }

  try {
    const [body, settings] = await Promise.all([
      request.json() as Promise<{
        title?: string;
        description?: string;
        content?: string;
        category?: string;
        tags?: unknown;
        status?: string;
      }>,
      getSiteSettings().catch(() => null)
    ]);

    const title = sanitizeTextInput(String(body.title ?? ""), 160);
    const content = String(body.content ?? "").trim();

    if (!title || !content) {
      return NextResponse.json(
        { error: "Headline and note content are required." },
        { status: 400 }
      );
    }

    const updated = await updateTextEntry({
      id,
      title,
      description:
        body.description !== undefined
          ? sanitizeTextInput(String(body.description), 400)
          : undefined,
      content,
      category:
        body.category !== undefined ? normalizeCategory(body.category) : undefined,
      tags: body.tags !== undefined ? normalizeTags(body.tags) : undefined,
      status:
        body.status === "draft"
          ? "draft"
          : body.status === "published"
            ? "published"
            : undefined
    });

    if (!updated) {
      return NextResponse.json({ error: "Note not found" }, { status: 404 });
    }

    await logAdminActivity({
      action: "note_update",
      targetType: "note",
      targetId: updated.id,
      summary: `Updated note "${updated.title}" (${updated.status})`,
      actor: settings?.adminDisplayName ?? "Admin",
      ipHash: getClientIpHash(request.headers)
    });

    revalidateTag("texts", { expire: 0 });
    revalidatePath("/");
    revalidatePath("/admin");
    revalidatePath(`/texts/${id}`);

    return NextResponse.json({ entry: updated });
  } catch (error) {
    console.error("[admin] update note failed", error);
    return NextResponse.json(
      { error: "Could not update note." },
      { status: 500 }
    );
  }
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
    return NextResponse.json({ error: "Note not found" }, { status: 404 });
  }

  try {
    const [deleted, settings] = await Promise.all([
      deleteTextEntryReturning(id),
      getSiteSettings().catch(() => null)
    ]);
    if (!deleted) {
      return NextResponse.json({ error: "Note not found" }, { status: 404 });
    }

    await logAdminActivity({
      action: "note_delete",
      targetType: "note",
      targetId: id,
      summary: `Deleted note "${deleted.title}"`,
      actor: settings?.adminDisplayName ?? "Admin",
      ipHash: getClientIpHash(request.headers)
    });

    revalidateTag("texts", { expire: 0 });
    revalidatePath("/");
    revalidatePath("/admin");

    return NextResponse.json({ ok: true, id });
  } catch (error) {
    console.error("[admin] delete note failed", error);
    return NextResponse.json(
      { error: "Could not delete note. Please try again." },
      { status: 500 }
    );
  }
}
