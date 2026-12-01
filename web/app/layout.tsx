import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "@fontsource/vt323/latin-400.css";
import "@fontsource/silkscreen/latin-400.css";
import "./globals.css";
import "./theme-y2k.css";
import { PREPAINT_SCRIPT } from "@/lib/theme";

// Geist ships as local font files (next/font/local); VT323 and Silkscreen come
// from @fontsource, so the UI stays fully offline in every theme.
export const metadata: Metadata = {
  title: "Siege · adaptive AI red team",
  description:
    "Watch an AI red team attack a tool-using agent turn by turn, then see the Cedar policy that blocks it.",
  openGraph: {
    title: "Siege · adaptive AI red team",
    description: "Attack the agent. Prove the fix. Cedar policies generated and replayed against every breach.",
    type: "website",
  },
};

// theme-color is updated at runtime by lib/theme.ts to match the chosen theme + mode.
export const viewport: Viewport = {
  themeColor: "#07080b",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      data-theme="default"
      data-mode="dark"
      className={`${GeistSans.variable} ${GeistMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: PREPAINT_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
