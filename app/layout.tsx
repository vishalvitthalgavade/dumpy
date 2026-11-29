import type { Metadata, Viewport } from "next";
import { MotionRoot, PageMotion } from "@/components/MotionPrimitives";
import { ThemeToggle } from "@/components/ThemeToggle";
import { ToastProvider } from "@/components/ToastProvider";
import { getMissingConfig } from "@/lib/config";
import { getCachedSiteSettings } from "@/lib/db";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  let title = "Dumpyard";
  let description =
    "A shared digital library for uploaded files, formatted notes, and instant previews.";
  if (getMissingConfig().length === 0) {
    try {
      const settings = await getCachedSiteSettings();
      title = settings.siteTitle || title;
      description = settings.heroDescription || description;
    } catch {
      // Fallback safely if database is unreachable during metadata generation
    }
  }
  return { title, description };
}

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f4f6" },
    { media: "(prefers-color-scheme: dark)", color: "#07080b" }
  ]
};

export default async function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  let defaultTheme: "dark" | "light" = "dark";
  if (getMissingConfig().length === 0) {
    try {
      const settings = await getCachedSiteSettings();
      defaultTheme = settings.defaultTheme;
    } catch {
      defaultTheme = "dark";
    }
  }

  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <script
          dangerouslySetInnerHTML={{
            __html: `
try {
  var savedTheme = localStorage.getItem("dumpyard-theme");
  document.documentElement.dataset.theme = (savedTheme === "light" || savedTheme === "dark") ? savedTheme : ${JSON.stringify(defaultTheme)};
} catch {}
`
          }}
        />
        <a className="skip-link" href="#main-content">
          Skip to content
        </a>
        <MotionRoot>
          <ToastProvider>
            <ThemeToggle defaultTheme={defaultTheme} />
            <PageMotion>
              <div id="main-content">{children}</div>
            </PageMotion>
          </ToastProvider>
        </MotionRoot>
      </body>
    </html>
  );
}
