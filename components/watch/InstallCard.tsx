"use client";

// "ScaleX as an app", in Settings (TASKS-TEDI 136): the browser's own install
// where it offers one, else the two presses that put it on the home screen.
// Nothing shows where it is already installed or can't be.

import { useEffect, useState, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { SheetCard } from "../sheet/PageHead";
import type { InstallWay } from "./install";
import { install, installOffer, installWay, onInstallOffer } from "./install";

export function InstallCard() {
  const t = useTranslations("watch.install");
  const offered = useSyncExternalStore(onInstallOffer, installOffer, () => null) !== null;
  const [way, setWay] = useState<InstallWay>(null);
  useEffect(() => {
    const nav = navigator as Navigator & { standalone?: boolean };
    setWay(
      installWay({
        userAgent: nav.userAgent,
        touchPoints: nav.maxTouchPoints,
        standalone:
          window.matchMedia("(display-mode: standalone)").matches || nav.standalone === true,
        offered,
      }),
    );
  }, [offered]);

  if (way === null) return null;
  return (
    <SheetCard title={t("title")}>
      <p className="wt-install">{t("line")}</p>
      {way === "button" ? (
        <button type="button" className="act" onClick={() => void install()}>
          {t("button")}
        </button>
      ) : (
        <p className="wt-install">{t(way)}</p>
      )}
    </SheetCard>
  );
}
