// /settings/alerts — the address of "Alerts and modules" until 2026-12-25, when
// it became Settings. Emails already sent link here, so it leads there.

import { redirect } from "next/navigation";

export default function AlertsPage(): never {
  redirect("/settings");
}
