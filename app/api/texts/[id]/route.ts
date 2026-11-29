import { revalidatePath, revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { deleteTextEntryReturning, isValidUuid } from "@/lib/db";

export async function DELETE(
  _request: Request,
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
    const deleted = await deleteTextEntryReturning(id);
    if (!deleted) {
      return NextResponse.json({ error: "Note not found" }, { status: 404 });
    }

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
