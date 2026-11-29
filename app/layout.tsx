import type { Metadata, Viewport } from "next";
import { MotionRoot, PageMotion } from "@/components/MotionPrimitives";
import { ThemeToggle } from "@/components/ThemeToggle";
import "./globals.css";

export const metadata: Metadata = {
  title: "Dumpyard",
  description: "A public file shelf for documents, archives, media, code, and saved text."
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#eef5f4" },
    { media: "(prefers-color-scheme: dark)", color: "#0b0f17" }
  ]
};

export default function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <script
          dangerouslySetInnerHTML={{
            __html: `
try {
  var savedTheme = localStorage.getItem("dumpyard-theme");
  var systemDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.dataset.theme = savedTheme || (systemDark ? "dark" : "light");
} catch {}
`
          }}
        />
        <a className="skip-link" href="#main-content">
          Skip to content
        </a>
        <MotionRoot>
          <ThemeToggle />
          <PageMotion>
            <div id="main-content">{children}</div>
          </PageMotion>
        </MotionRoot>
      </body>
    </html>
  );
}
