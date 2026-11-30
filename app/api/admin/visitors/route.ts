import { NextResponse } from "next/server";
import {
  clearVisitorHistory,
  deleteVisitorSession
} from "@/lib/analytics";
import { requireSuperAdmin } from "@/lib/auth";
import { isValidUuid } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function DELETE(request: Request) {
  try {
    await requireSuperAdmin();
  } catch {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as {
      id?: unknown;
      all?: unknown;
    };

    if (body.all === true) {
      const deletedCount = await clearVisitorHistory();
      return NextResponse.json({ ok: true, deletedCount });
    }

    const id = typeof body.id === "string" ? body.id : "";
    if (!isValidUuid(id)) {
      return NextResponse.json(
        { error: "Valid visitor id or all flag is required." },
        { status: 400 }
      );
    }

    const deleted = await deleteVisitorSession(id);
    if (!deleted) {
      return NextResponse.json(
        { error: "Visitor session not found." },
        { status: 404 }
      );
    }

    return NextResponse.json({ ok: true, id });
  } catch (error) {
    console.error("[admin] visitor history delete failed", error);
    return NextResponse.json(
      { error: "Could not delete visitor history." },
      { status: 500 }
    );
  }
}
