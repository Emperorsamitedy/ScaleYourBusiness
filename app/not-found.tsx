// Any address with no page behind it, in the reader's language and on the
// entrance's look (app/auth-v2.css). Next.js would otherwise show its own
// unstyled English page.

import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Logo } from "../components/brand/Mark";
import "./auth-v2.css";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("legal.notFound");
  return { title: `${t("title")} · ScaleX` };
}

export default async function NotFound() {
  const t = await getTranslations("legal.notFound");
  return (
    <div className="ax ax-signin">
      <Link href="/" className="ax-logo">
        <Logo onDark />
      </Link>
      <main className="ax-card">
        <h1 className="ax-title">{t("title")}</h1>
        <p className="ax-copy">{t("body")}</p>
        <Link href="/" className="ax-btn ax-primary">
          {t("home")}
        </Link>
      </main>
    </div>
  );
}
