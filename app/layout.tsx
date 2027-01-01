import { siteOrigin } from "@/lib/site-origin";
import { AppWords } from "../components/locale/Words";
import { AppFrame } from "../components/nav/AppFrame";
import { requestAssistantName } from "../lib/assistant/name-store";
import { pickWords } from "../lib/i18n/page-words";
import type { Words } from "../lib/i18n/page-words";
import list from "../lib/i18n/page-words.json";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { getLocale, getMessages, getTimeZone } from "next-intl/server";
import { Archivo, IBM_Plex_Mono, Zilla_Slab } from "next/font/google";
import "./globals.css";
import "./sheet.css";

// The sheet system's three faces (specs/ux-spec-v1.md §2), and only
// these: Zilla Slab for the one display figure or heading per sheet,
// Archivo for prose, IBM Plex Mono for every figure and label. On the
// owner's screens only Archivo is used (2026-11-18, and for figures too
// since 2026-12-27); app/sheet.css holds the switch.
const zilla = Zilla_Slab({
  subsets: ["latin", "latin-ext"],
  weight: ["500", "600", "700"],
  style: ["normal", "italic"],
  variable: "--font-zilla",
  display: "swap",
});

const archivo = Archivo({
  subsets: ["latin", "latin-ext"],
  weight: "variable",
  variable: "--font-archivo",
  display: "swap",
});

const plexMono = IBM_Plex_Mono({
  subsets: ["latin", "latin-ext"],
  weight: ["400", "500", "600"],
  variable: "--font-plex-mono",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(siteOrigin()),
  title: "ScaleX",
  description: "Find out where your business actually leaks money.",
  openGraph: { siteName: "ScaleX", type: "website" },
};

// L-1: the language comes from the language cookie through the status gate
// (i18n/request.ts); every screen below reads its words from that catalogue.
// This layout is not drawn again from page to page, so it sends the frame's
// words alone; each folder's own layout sends that page's (lib/i18n/page-words.ts).
export default async function RootLayout({ children }: { children: ReactNode }) {
  const [locale, timeZone, all, assistant] = await Promise.all([
    getLocale(),
    getTimeZone(),
    getMessages(),
    requestAssistantName(),
  ]);
  return (
    <html lang={locale} className={`${zilla.variable} ${archivo.variable} ${plexMono.variable}`}>
      <body>
        <AppWords
          locale={locale}
          stamp={`${locale} ${assistant}`}
          timeZone={timeZone}
          words={pickWords(all as Words, list.always)}
        >
          <AppFrame>{children}</AppFrame>
        </AppWords>
      </body>
    </html>
  );
}
