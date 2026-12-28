// "Download: Excel | PDF" (TASKS-TEDI 129): one calm control, two real
// links, so the middle button, a long press and "Save link as" all work.
// Excel and PDF are names, the same in every language.

import { useTranslations } from "next-intl";
import "../../app/download.css";

/** Pure: the route with ?format= added, whatever it already carries. */
export function formatHref(href: string, format: "xlsx" | "pdf"): string {
  const [path = "", hash] = href.split("#");
  const joined = `${path}${path.includes("?") ? "&" : "?"}format=${format}`;
  return hash === undefined ? joined : `${joined}#${hash}`;
}

export function DownloadButtons({
  href,
  label,
}: {
  /** The route, without its format. */
  href: string;
  /** What is downloaded, when "Download" alone doesn't say it. */
  label?: string;
}) {
  const t = useTranslations("download");
  const name = label ?? t("label");
  return (
    <div className="dl" role="group" aria-label={name}>
      <span className="dl-label" aria-hidden="true">
        {name}
      </span>
      <span className="dl-links">
        <a className="dl-link" href={formatHref(href, "xlsx")} aria-label={t("excel")} download>
          Excel
        </a>
        <a className="dl-link" href={formatHref(href, "pdf")} aria-label={t("pdf")} download>
          PDF
        </a>
      </span>
    </div>
  );
}
