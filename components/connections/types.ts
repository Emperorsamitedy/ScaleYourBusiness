// What GET /api/connections answers with, as the screen reads it. Types only.

import type { OneButtonOffer } from "../../lib/connectors/oauth/platforms";
import type { GuideEntry } from "./words";

export type Verification = "reported" | "probed";
export type Matching = "product" | "channel" | null;

export interface CredentialField {
  name: string;
  label: string;
  placeholder: string;
  secret: boolean;
  multiline?: boolean;
}

export interface ProviderOption {
  id: string;
  label: string;
  scope_verification: Verification;
  guide: GuideEntry[];
  credential_fields: CredentialField[];
  matching: Matching;
  /** One button in place of a key, where ScaleX's side is set up for it (task 120). */
  one_button: OneButtonOffer | null;
}

export interface Connection {
  id: string;
  provider: string;
  label: string;
  status: "connected" | "paused" | "failed" | "disconnected";
  scope_verification: Verification;
  granted_scopes: string[];
  /** Shopify: read_customers is given, and customer data still waits for a yes of its own there. */
  customer_data_withheld?: boolean;
  /** Made with one button, through ScaleX's own app: it can't be given more than that button asks. */
  one_button?: boolean;
  cursor: string | null;
  last_sync_at: string | null;
  /** Stores: how the last stock read went; null where none was tried. */
  stock_read?: { ok_at: string | null; failed_at: string | null; too_many: boolean } | null;
  failure_count: number;
  last_error: string | null;
  created_at: string;
  disconnected_at: string | null;
  history_days: number;
  matching: Matching;
}

export interface View {
  connections: Connection[];
  /** The platforms in the order they are worth connecting (lib/connectors/first.ts). */
  first?: string[];
  providers: ProviderOption[];
}
