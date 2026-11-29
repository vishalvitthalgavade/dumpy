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
    { media: "(prefers-color-scheme: light)", color: "#f4f4f6" },
    { media: "(prefers-color-scheme: dark)", color: "#07080b" }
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
  document.documentElement.dataset.theme = (savedTheme === "light" || savedTheme === "dark") ? savedTheme : "dark";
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
