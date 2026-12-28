// Each platform's setup steps on /connections, in the order of the platform's
// own screens (TASKS-MARKETING G-2): the ids of its words under
// connections.steps, the step that lists what is granted, and the notes said
// before or after them (connections.stepNotes). Pure, and safe in the browser.

export interface SetupPlan {
  steps: readonly string[];
  /** The step the scope guide is listed under; null when no step sets permissions. */
  guideAfter: string | null;
  /** With no such step, the note the list stands under instead. */
  reads?: string;
  before?: readonly string[];
  after?: readonly string[];
}

const upTo = (n: number): readonly string[] => Array.from({ length: n }, (_, i) => `s${i + 1}`);

export const SETUP_STEPS: Readonly<Record<string, SetupPlan>> = {
  stripe: { steps: upTo(7), guideAfter: "s4" },
  shopify: { steps: upTo(9), guideAfter: "s4" },
  woocommerce: { steps: upTo(6), guideAfter: "s4" },
  ga4: { steps: upTo(9), guideAfter: "s7", after: ["google_new", "google_blocked"] },
  // Square's personal token can't be limited, so no step may say to limit it.
  square: {
    steps: upTo(4),
    guideAfter: null,
    reads: "square_reads",
    before: ["square_before"],
    after: ["square_after"],
  },
  search_console: {
    steps: upTo(9),
    guideAfter: "s7",
    after: ["google_new", "google_blocked", "search_after"],
  },
  meta_ads: { steps: upTo(11), guideAfter: "s9", before: ["meta_before"] },
};

/** Before and at Instagram's own sign-in: the words are connections.instagram.steps. */
export const INSTAGRAM_STEPS: readonly string[] = upTo(4);
