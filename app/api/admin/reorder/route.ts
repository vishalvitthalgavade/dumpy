import { revalidatePath, revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/auth";
import {
  getSiteSettings,
  isValidUuid,
  logAdminActivity,
  reorderFiles,
  reorderTexts
} from "@/lib/db";
import { getClientIpHash } from "@/lib/rate-limit";

export async function POST(request: Request) {
  try {
    await requireSuperAdmin();
  } catch {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const [body, settings] = await Promise.all([
      request.json() as Promise<{ type?: unknown; ids?: unknown }>,
      getSiteSettings().catch(() => null)
    ]);

    const type = body.type === "files" || body.type === "notes" ? body.type : null;
    const rawIds = Array.isArray(body.ids) ? body.ids : [];
    const ids = rawIds.filter(
      (item): item is string => typeof item === "string" && isValidUuid(item)
    );

    if (!type || ids.length === 0) {
      return NextResponse.json(
        { error: "Valid type and ordered ids are required." },
        { status: 400 }
      );
    }

    if (type === "files") {
      await reorderFiles(ids);
      revalidateTag("files", { expire: 0 });
    } else {
      await reorderTexts(ids);
      revalidateTag("texts", { expire: 0 });
    }

    await logAdminActivity({
      action: type === "files" ? "files_reorder" : "notes_reorder",
      targetType: type === "files" ? "file" : "note",
      summary: `Reordered ${ids.length} ${type} positions`,
      actor: settings?.adminDisplayName ?? "Advanced Admin",
      ipHash: getClientIpHash(request.headers)
    });

    revalidatePath("/");
    revalidatePath("/admin");

    return NextResponse.json({ ok: true, count: ids.length });
  } catch (error) {
    console.error("[admin] reorder failed", error);
    return NextResponse.json(
      { error: "Could not save new order." },
      { status: 500 }
    );
  }
}
