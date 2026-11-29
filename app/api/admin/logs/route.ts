import { NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/auth";
import {
  clearAdminActivityLogs,
  deleteAdminActivityLog,
  getAdminActivityLogs,
  isValidUuid
} from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireSuperAdmin();
  } catch {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const logs = await getAdminActivityLogs(80);
  return NextResponse.json({ logs }, { headers: { "Cache-Control": "no-store" } });
}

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
      const deletedCount = await clearAdminActivityLogs();
      return NextResponse.json({ ok: true, deletedCount });
    }

    const id = typeof body.id === "string" ? body.id : "";
    if (!isValidUuid(id)) {
      return NextResponse.json(
        { error: "Valid log id or all flag is required." },
        { status: 400 }
      );
    }

    const deleted = await deleteAdminActivityLog(id);
    if (!deleted) {
      return NextResponse.json(
        { error: "Activity log entry not found." },
        { status: 404 }
      );
    }

    return NextResponse.json({ ok: true, id });
  } catch (error) {
    console.error("[admin] activity log delete failed", error);
    return NextResponse.json(
      { error: "Could not delete activity log entry." },
      { status: 500 }
    );
  }
}
