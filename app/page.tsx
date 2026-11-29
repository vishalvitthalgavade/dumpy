import { AnalyticsTracker } from "@/components/AnalyticsTracker";
import { DataNotice } from "@/components/DataNotice";
import { PublicLibraryShell } from "@/components/PublicLibraryShell";
import { SetupNotice } from "@/components/SetupNotice";
import { getCachedAllContentAnalyticsMaps } from "@/lib/analytics";
import { getMissingConfig } from "@/lib/config";
import {
  getCachedFiles,
  getCachedPublishedTextEntries,
  getCachedSiteSettings
} from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function Home() {
  const missingConfig = getMissingConfig();
  if (missingConfig.length) return <SetupNotice missing={missingConfig} />;

  let files;
  let notes;
  let settings;
  let analyticsMaps: Awaited<ReturnType<typeof getCachedAllContentAnalyticsMaps>>;

  try {
    [files, notes, settings, analyticsMaps] = await Promise.all([
      getCachedFiles(),
      getCachedPublishedTextEntries(),
      getCachedSiteSettings(),
      getCachedAllContentAnalyticsMaps().catch(() => ({ files: {}, texts: {} }))
    ]);
  } catch (error) {
    console.error("[home] failed to load shelf", error);
    return <DataNotice />;
  }

  return (
    <main className="shell">
      <AnalyticsTracker path="/" />
      <PublicLibraryShell
        fileAnalytics={analyticsMaps.files}
        files={files}
        notes={notes}
        settings={settings}
        textAnalytics={analyticsMaps.texts}
      />
    </main>
  );
}
