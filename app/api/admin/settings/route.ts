import { revalidatePath, revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import {
  getSiteSettings,
  logAdminActivity,
  updateSiteSettings
} from "@/lib/db";
import { getClientIpHash } from "@/lib/rate-limit";
import {
  normalizeExtensionsList,
  sanitizeTextInput
} from "@/lib/security";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireAdmin();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const settings = await getSiteSettings();
  return NextResponse.json({ settings }, { headers: { "Cache-Control": "no-store" } });
}

export async function PATCH(request: Request) {
  try {
    await requireAdmin();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await request.json()) as {
      siteTitle?: unknown;
      siteTagline?: unknown;
      heroEyebrow?: unknown;
      heroHeading?: unknown;
      heroDescription?: unknown;
      adminDisplayName?: unknown;
      adminEmail?: unknown;
      maxUploadMb?: unknown;
      allowedExtensions?: unknown;
      defaultTheme?: unknown;
    };

    const updated = await updateSiteSettings({
      siteTitle:
        body.siteTitle !== undefined
          ? sanitizeTextInput(String(body.siteTitle), 60) || "Dumpyard"
          : undefined,
      siteTagline:
        body.siteTagline !== undefined
          ? sanitizeTextInput(String(body.siteTagline), 120)
          : undefined,
      heroEyebrow:
        body.heroEyebrow !== undefined
          ? sanitizeTextInput(String(body.heroEyebrow), 60)
          : undefined,
      heroHeading:
        body.heroHeading !== undefined
          ? sanitizeTextInput(String(body.heroHeading), 140)
          : undefined,
      heroDescription:
        body.heroDescription !== undefined
          ? sanitizeTextInput(String(body.heroDescription), 320)
          : undefined,
      adminDisplayName:
        body.adminDisplayName !== undefined
          ? sanitizeTextInput(String(body.adminDisplayName), 60) || "Admin"
          : undefined,
      adminEmail:
        body.adminEmail !== undefined
          ? sanitizeTextInput(String(body.adminEmail), 120)
          : undefined,
      maxUploadMb:
        body.maxUploadMb !== undefined ? Number(body.maxUploadMb) : undefined,
      allowedExtensions:
        body.allowedExtensions !== undefined
          ? normalizeExtensionsList(body.allowedExtensions)
          : undefined,
      defaultTheme: body.defaultTheme === "light" ? "light" : "dark"
    });

    await logAdminActivity({
      action: "settings_update",
      targetType: "settings",
      summary: "Updated site appearance, upload limits, and admin profile settings",
      actor: updated.adminDisplayName,
      ipHash: getClientIpHash(request.headers)
    });

    revalidateTag("settings", { expire: 0 });
    revalidatePath("/");
    revalidatePath("/admin");

    return NextResponse.json({ settings: updated });
  } catch (error) {
    console.error("[admin] settings update failed", error);
    return NextResponse.json(
      { error: "Could not save settings." },
      { status: 500 }
    );
  }
}
