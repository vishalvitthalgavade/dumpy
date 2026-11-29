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
  try {
    [files, notes, settings] = await Promise.all([
      getCachedFiles(),
      getCachedPublishedTextEntries(),
      getCachedSiteSettings()
    ]);
  } catch (error) {
    console.error("[home] failed to load shelf", error);
    return <DataNotice />;
  }

  const analyticsMaps = await getCachedAllContentAnalyticsMaps().catch(() => ({
    files: {},
    texts: {}
  }));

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
