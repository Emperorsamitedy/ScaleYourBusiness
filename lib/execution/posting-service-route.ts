// The posting service's three provider ids and the route a publish proposal
// names for it (TASKS-TEDI 144). Pure and without imports, so the pause, the
// queue's planner and the provider itself share one spelling.

export const INSTAGRAM_SERVICE = "instagram_service" as const;
export const FACEBOOK_SERVICE = "facebook_service" as const;
export const TIKTOK_SERVICE = "tiktok_service" as const;
export type PostingServiceProviderId =
  | typeof INSTAGRAM_SERVICE
  | typeof FACEBOOK_SERVICE
  | typeof TIKTOK_SERVICE;

/** A publish proposal's route when it goes out through the posting service. */
export const POSTING_SERVICE_ROUTE = "posting_service" as const;

export const SERVICE_PROVIDER: Readonly<
  Record<"instagram" | "facebook" | "tiktok", PostingServiceProviderId>
> = {
  instagram: INSTAGRAM_SERVICE,
  facebook: FACEBOOK_SERVICE,
  tiktok: TIKTOK_SERVICE,
};
export const SERVICE_PLATFORM: Readonly<
  Record<PostingServiceProviderId, "instagram" | "facebook" | "tiktok">
> = {
  instagram_service: "instagram",
  facebook_service: "facebook",
  tiktok_service: "tiktok",
};

export function isPostingServiceProvider(p: string): p is PostingServiceProviderId {
  return p === INSTAGRAM_SERVICE || p === FACEBOOK_SERVICE || p === TIKTOK_SERVICE;
}
