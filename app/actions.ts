"use server";

import { revalidatePath, updateTag } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { del } from "@vercel/blob";
import {
  clearAdminSession,
  createAdminSession,
  requireAdmin,
  verifyPassword
} from "@/lib/auth";
import {
  createTextEntry,
  deleteFileReturning,
  deleteTextEntryReturning,
  getSiteSettings,
  logAdminActivity,
  type NoteStatus,
  type TextEntry,
  updateFileMetadata,
  updateTextEntry
} from "@/lib/db";
import { checkRateLimit, getClientIpHash } from "@/lib/rate-limit";
import {
  normalizeCategory,
  normalizeTags,
  sanitizeFileName,
  sanitizeTextInput
} from "@/lib/security";

export type ActionFeedbackState = {
  ok: boolean;
  message?: string;
  error?: string;
  entry?: TextEntry;
  nonce?: number;
};

export async function loginAction(formData: FormData) {
  const headerStore = await headers();
  const ipHash = getClientIpHash(headerStore);
  const limit = checkRateLimit(`login:${ipHash}`, 12, 15 * 60 * 1000);
  if (!limit.allowed) {
    redirect("/admin/login?error=rate");
  }

  const password = String(formData.get("password") ?? "");
  const role = await verifyPassword(password);

  if (!role) {
    await logAdminActivity({
      action: "login_failed",
      targetType: "auth",
      summary: "Failed admin login attempt",
      ipHash
    });
    redirect("/admin/login?error=1");
  }

  const settings = await getSiteSettings().catch(() => null);
  await createAdminSession(role);
  await logAdminActivity({
    action: "login",
    targetType: "auth",
    summary:
      role === "super"
        ? "Signed in to advanced admin panel"
        : "Signed in to regular admin panel",
    actor: role === "super" ? `${settings?.adminDisplayName ?? "Admin"} (Advanced)` : "Regular Admin",
    ipHash
  });
  redirect("/admin");
}

export async function logoutAction() {
  await clearAdminSession();
  redirect("/");
}

export async function createTextAction(formData: FormData) {
  try {
    await requireAdmin();
  } catch {
    redirect("/admin/login");
  }

  const title = sanitizeTextInput(String(formData.get("title") ?? ""), 160);
  const description = sanitizeTextInput(String(formData.get("description") ?? ""), 400);
  const content = String(formData.get("content") ?? "").trim();
  const category = normalizeCategory(String(formData.get("category") ?? ""));
  const tags = normalizeTags(String(formData.get("tags") ?? ""));
  const status: NoteStatus =
    String(formData.get("status") ?? "") === "draft" ? "draft" : "published";

  if (!title || !content) {
    redirect("/admin?noteError=1");
  }

  await createTextEntry({ title, description, content, category, tags, status });

  updateTag("texts");
  revalidatePath("/");
  revalidatePath("/admin");
}

export async function createTextStateAction(
  _prevState: ActionFeedbackState,
  formData: FormData
): Promise<ActionFeedbackState> {
  try {
    await requireAdmin();
  } catch {
    return {
      ok: false,
      error: "Your admin session expired. Please sign in again.",
      nonce: Date.now()
    };
  }

  const title = sanitizeTextInput(String(formData.get("title") ?? ""), 160);
  const description = sanitizeTextInput(String(formData.get("description") ?? ""), 400);
  const content = String(formData.get("content") ?? "").trim();
  const category = normalizeCategory(String(formData.get("category") ?? ""));
  const tags = normalizeTags(String(formData.get("tags") ?? ""));
  const status: NoteStatus =
    String(formData.get("status") ?? "") === "draft" ? "draft" : "published";

  if (!title || !content) {
    return {
      ok: false,
      error: "Both a headline and note text are required.",
      nonce: Date.now()
    };
  }

  try {
    const [entry, settings, headerStore] = await Promise.all([
      createTextEntry({ title, description, content, category, tags, status }),
      getSiteSettings().catch(() => null),
      headers()
    ]);

    if (!entry) {
      throw new Error("Could not create text entry.");
    }

    await logAdminActivity({
      action: "note_create",
      targetType: "note",
      targetId: entry.id,
      summary: `Saved ${entry.status} note "${entry.title}"`,
      actor: settings?.adminDisplayName ?? "Admin",
      ipHash: getClientIpHash(headerStore)
    });

    updateTag("texts");
    revalidatePath("/");
    revalidatePath("/admin");
    return {
      ok: true,
      message: "zala re uploading",
      entry,
      nonce: Date.now()
    };
  } catch (error) {
    console.error("[admin] createTextStateAction failed", error);
    return {
      ok: false,
      error: "Could not save the note right now. Please try again.",
      nonce: Date.now()
    };
  }
}

export async function updateTextAction(formData: FormData) {
  try {
    await requireAdmin();
  } catch {
    redirect("/admin/login");
  }

  const id = String(formData.get("id") ?? "");
  const title = sanitizeTextInput(String(formData.get("title") ?? ""), 160);
  const description = sanitizeTextInput(String(formData.get("description") ?? ""), 400);
  const content = String(formData.get("content") ?? "").trim();
  const category = normalizeCategory(String(formData.get("category") ?? ""));
  const tags = normalizeTags(String(formData.get("tags") ?? ""));
  const status: NoteStatus =
    String(formData.get("status") ?? "") === "draft" ? "draft" : "published";

  if (!id || !title || !content) {
    redirect(`/admin/texts/${id}/edit?error=1`);
  }

  const [updated, settings, headerStore] = await Promise.all([
    updateTextEntry({ id, title, description, content, category, tags, status }),
    getSiteSettings().catch(() => null),
    headers()
  ]);

  if (updated) {
    await logAdminActivity({
      action: "note_update",
      targetType: "note",
      targetId: updated.id,
      summary: `Updated note "${updated.title}" (${updated.status})`,
      actor: settings?.adminDisplayName ?? "Admin",
      ipHash: getClientIpHash(headerStore)
    });
  }

  updateTag("texts");
  revalidatePath("/");
  revalidatePath("/admin");
  revalidatePath(`/texts/${id}`);
  revalidatePath(`/admin/texts/${id}/edit`);
  redirect("/admin?section=notes&updated=note");
}

export async function deleteTextAction(formData: FormData) {
  try {
    await requireAdmin();
  } catch {
    redirect("/admin/login");
  }

  const id = String(formData.get("id") ?? "");
  if (!id) {
    return;
  }
  await deleteTextEntryReturning(id);

  updateTag("texts");
  revalidatePath("/");
  revalidatePath("/admin");
}

export async function updateFileAction(formData: FormData) {
  try {
    await requireAdmin();
  } catch {
    redirect("/admin/login");
  }

  const id = String(formData.get("id") ?? "");
  const title = sanitizeTextInput(String(formData.get("title") ?? ""), 140);
  const cleanFileName = sanitizeFileName(String(formData.get("fileName") ?? ""));
  const description = sanitizeTextInput(String(formData.get("description") ?? ""), 400);
  const category = normalizeCategory(String(formData.get("category") ?? ""));
  const tags = normalizeTags(String(formData.get("tags") ?? ""));

  if (!id || !title) {
    redirect(`/admin/files/${id}/edit?error=1`);
  }

  const [updated, settings, headerStore] = await Promise.all([
    updateFileMetadata({
      id,
      title,
      fileName: cleanFileName || undefined,
      description,
      category,
      tags
    }),
    getSiteSettings().catch(() => null),
    headers()
  ]);

  if (updated) {
    await logAdminActivity({
      action: "file_update",
      targetType: "file",
      targetId: updated.id,
      summary: `Updated file metadata for "${updated.title}"`,
      actor: settings?.adminDisplayName ?? "Admin",
      ipHash: getClientIpHash(headerStore)
    });
  }

  updateTag("files");
  revalidatePath("/");
  revalidatePath("/admin");
  revalidatePath(`/files/${id}`);
  revalidatePath(`/admin/files/${id}/edit`);
  redirect("/admin?section=files&updated=file");
}

export async function deleteFileAction(formData: FormData) {
  try {
    await requireAdmin();
  } catch {
    redirect("/admin/login");
  }

  const id = String(formData.get("id") ?? "");
  if (!id) {
    return;
  }

  const deleted = await deleteFileReturning(id);
  if (deleted?.blobUrl && process.env.BLOB_READ_WRITE_TOKEN) {
    const blobUrl = deleted.blobUrl;
    after(async () => {
      try {
        await del(blobUrl);
      } catch (error) {
        console.error("[admin] blob delete failed", error);
      }
    });
  }

  updateTag("files");
  revalidatePath("/");
  revalidatePath("/admin");
}
