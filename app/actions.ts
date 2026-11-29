"use server";

import { revalidatePath, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { del } from "@vercel/blob";
import {
  clearAdminSession,
  createAdminSession,
  requireAdmin,
  verifyPassword
} from "@/lib/auth";
import {
  createTextEntry,
  deleteFile,
  deleteTextEntry,
  getFileMeta,
  updateFileTitle,
  updateTextEntry
} from "@/lib/db";

export type ActionFeedbackState = {
  ok: boolean;
  message?: string;
  error?: string;
  nonce?: number;
};

export async function loginAction(formData: FormData) {
  const password = String(formData.get("password") ?? "");

  if (!verifyPassword(password)) {
    redirect("/admin/login?error=1");
  }

  await createAdminSession();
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

  const title = String(formData.get("title") ?? "").trim();
  const content = String(formData.get("content") ?? "").trim();

  if (!title || !content) {
    redirect("/admin?noteError=1");
  }

  await createTextEntry({ title, content });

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

  const title = String(formData.get("title") ?? "").trim();
  const content = String(formData.get("content") ?? "").trim();

  if (!title || !content) {
    return {
      ok: false,
      error: "Both a headline and note text are required.",
      nonce: Date.now()
    };
  }

  try {
    await createTextEntry({ title, content });
    updateTag("texts");
    revalidatePath("/");
    revalidatePath("/admin");
    return {
      ok: true,
      message: "Note saved and published to the shelf.",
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
  const title = String(formData.get("title") ?? "").trim();
  const content = String(formData.get("content") ?? "").trim();

  if (!id || !title || !content) {
    redirect(`/admin/texts/${id}/edit?error=1`);
  }

  await updateTextEntry({ id, title, content });

  updateTag("texts");
  revalidatePath("/");
  revalidatePath("/admin");
  revalidatePath(`/texts/${id}`);
  revalidatePath(`/admin/texts/${id}/edit`);
  redirect(`/admin/texts/${id}/edit?updated=1`);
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
  await deleteTextEntry(id);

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
  const title = String(formData.get("title") ?? "").trim();
  const rawFileName = String(formData.get("fileName") ?? "").trim();
  const cleanFileName = rawFileName
    .split(/[\\/]/)
    .pop()
    ?.replace(/[\u0000-\u001f]/g, "")
    .trim();

  if (!id || !title) {
    redirect(`/admin/files/${id}/edit?error=1`);
  }

  await updateFileTitle(id, title, cleanFileName || undefined);

  updateTag("files");
  revalidatePath("/");
  revalidatePath("/admin");
  revalidatePath(`/files/${id}`);
  revalidatePath(`/admin/files/${id}/edit`);
  redirect(`/admin/files/${id}/edit?updated=1`);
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

  const file = await getFileMeta(id);
  if (file?.blobUrl && process.env.BLOB_READ_WRITE_TOKEN) {
    try {
      await del(file.blobUrl);
    } catch (error) {
      console.error("[admin] blob delete failed, continuing DB cleanup", error);
    }
  }
  await deleteFile(id);

  updateTag("files");
  revalidatePath("/");
  revalidatePath("/admin");
}
