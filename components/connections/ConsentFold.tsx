"use client";

// What a permission allows (docs/DASHBOARD-OVERHAUL.md, L6; TASKS-TEDI 96).
// While it is being granted: what ScaleX may do in one or two short lines, any
// limit the platform sets, and that nothing happens without the person's
// approval (campaign email only sends, so its line speaks of sending alone:
// `approvalFor`, TASKS-TEDI 148). The full wording the consent keeps on record
// (rule 13) is one press away, then and at any other time, never removed.

import type { ReactNode } from "react";
import { Fold } from "../sheet/Fold";
import { useCn } from "./useCn";

/** The permissions with a short form: the keys of `connections.consent.may`. */
export type ConsentId =
  | "meta_publish"
  | "meta_ads"
  | "shopify_write"
  | "instagram"
  | "facebook_service"
  | "tiktok_service"
  | "tiktok_posting"
  | "tiktok_ads"
  | "google_ads"
  | "google"
  | "email";

export function ConsentFold({
  of,
  open,
  limit = true,
  beside = [],
  children,
}: {
  of: ConsentId;
  /** The permission is being granted right now: its short lines are shown. */
  open: boolean;
  /** False when the platform's limit doesn't apply to this account. */
  limit?: boolean;
  /** What else this sign-in asks for, beside posting: keys of `connections.consent.beside`. */
  beside?: readonly string[];
  children: ReactNode;
}) {
  const { t } = useCn("connections.write");
  const { t: tc } = useCn("connections.consent");
  const lines = [
    `may.${of}.a`,
    `may.${of}.b`,
    ...beside.map((what) => `beside.${what}`),
    ...(limit ? [`limit.${of}`] : []),
  ];
  return (
    <>
      {open && (
        <ul className="cn-list cn-may">
          {lines
            .filter((key) => tc.has(key))
            .map((key) => (
              <li key={key}>{tc(key)}</li>
            ))}
          <li>{tc(tc.has(`approvalFor.${of}`) ? `approvalFor.${of}` : "approval")}</li>
        </ul>
      )}
      <Fold summary={open ? tc("full") : t("allows")} className="cn-allows">
        {children}
      </Fold>
    </>
  );
}
