// Whether a shop's product is on sale, from the platform's own status word
// (P2-15). Shared by the matcher and the screen, so it holds no database
// import.
//
// Two products can carry the same name: the one on sale and an old copy
// left in the archive. Matching the old copy would count no sales at all,
// and the two names read the same, so the screen says which is which.

export type NotOnSale = "archived" | "unpublished";

const NOT_ON_SALE: Readonly<Record<string, NotOnSale>> = {
  // Shopify: ACTIVE and UNLISTED can be bought.
  archived: "archived",
  draft: "unpublished",
  // WooCommerce: only "publish" is on sale to everyone.
  pending: "unpublished",
  future: "unpublished",
  private: "unpublished",
  trash: "archived",
};

/** Why an item can't be bought, or null when it can, or when the status is missing or unknown. */
export function notOnSale(status: string | null): NotOnSale | null {
  return status === null ? null : (NOT_ON_SALE[status.toLowerCase()] ?? null);
}
