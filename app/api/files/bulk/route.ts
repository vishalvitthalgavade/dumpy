import { del } from "@vercel/blob";
import { revalidatePath, revalidateTag } from "next/cache";
import { after, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import {
  bulkDeleteFiles,
  bulkUpdateFilesCategory,
  getSiteSettings,
  logAdminActivity
} from "@/lib/db";
import { getClientIpHash } from "@/lib/rate-limit";
import { normalizeCategory } from "@/lib/security";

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
    const [body, settings] = await Promise.all([
      request.json() as Promise<{
        action?: unknown;
        ids?: unknown;
        category?: unknown;
      }>,
      getSiteSettings().catch(() => null)
    ]);

    const ids = Array.isArray(body.ids)
      ? body.ids.filter((id): id is string => typeof id === "string")
      : [];

    if (ids.length === 0) {
      return NextResponse.json(
        { error: "Select at least one file." },
        { status: 400 }
      );
    }

    const ipHash = getClientIpHash(request.headers);

    if (body.action === "delete") {
      const deletedRows = await bulkDeleteFiles(ids);
      const blobUrls = deletedRows
        .map((r) => r.blob_url)
        .filter((u): u is string => Boolean(u));

      if (blobUrls.length > 0 && process.env.BLOB_READ_WRITE_TOKEN) {
        after(async () => {
          await Promise.all(blobUrls.map((u) => del(u).catch(() => undefined)));
        });
      }

      await logAdminActivity({
        action: "bulk_delete",
        targetType: "file",
        summary: `Bulk deleted ${deletedRows.length} file(s)`,
        actor: settings?.adminDisplayName ?? "Admin",
        ipHash
      });

      revalidateTag("files", { expire: 0 });
      revalidatePath("/");
      revalidatePath("/admin");

      return NextResponse.json({
        ok: true,
        deletedIds: deletedRows.map((r) => r.id)
      });
    }

    if (body.action === "category") {
      const category = normalizeCategory(
        typeof body.category === "string" ? body.category : ""
      );
      const count = await bulkUpdateFilesCategory(ids, category);

      await logAdminActivity({
        action: "bulk_category",
        targetType: "file",
        summary: `Changed category to "${category}" for ${count} file(s)`,
        actor: settings?.adminDisplayName ?? "Admin",
        ipHash
      });

      revalidateTag("files", { expire: 0 });
      revalidatePath("/");
      revalidatePath("/admin");

      return NextResponse.json({ ok: true, count, category });
    }

    return NextResponse.json({ error: "Unsupported bulk action." }, { status: 400 });
  } catch (error) {
    console.error("[admin] bulk file action failed", error);
    return NextResponse.json(
      { error: "Bulk operation failed. Please try again." },
      { status: 500 }
    );
  }
}
