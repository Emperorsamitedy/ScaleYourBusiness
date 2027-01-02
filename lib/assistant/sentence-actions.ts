// The actions a screen used to hold for a click, read from one sentence —
// TASKS-LEX LX-6..8 (the owner, 2026-12-01: "make it do all those").
//
// Each runner finds the ONE thing the sentence names (a review, a post, a
// supplier's order, a capability), builds the proposal through the module's
// own function, and hands back the screen's second step for after the
// approval. More than one match, or a missing input, is a question back.
// Nothing here approves: the chat does, on the owner's word (LX-O1), through
// the queue's own approveProposal. The two exceptions call the module's own
// "approve and do" function, because that module has no other path:
//   - a Google review reply: approveGoogleReply records and approves at once,
//     so it runs only on the owner's word with the showing switched off.
//     Shown first, the words are handed back and posted on the press
//     (lib/assistant/showing.ts); without the word, they are for the Reviews
//     screen;
//   - the Trust Ladder: a station is a setting, not a proposal; the owner's
//     word moves it through the ladder's own changeStation / request +
//     confirm, with every eligibility check the screen runs (D21).

import { TIKTOK_MUSIC_TERMS, tiktokSettingsLine } from "../content/tiktok-card";
import { trFor } from "../i18n/server-tr";
import { addressIn } from "../presence/detect";
import type { ProposalRow } from "../proposals/service";
import type { ActionRunOutcome, RunAction, RunContext, Say } from "./run-action";
import {
  amountsFor,
  ibanIn,
  itemWords,
  moneyIn,
  orderNumberIn,
  payeeIn,
  pickByWords,
  quotedChange,
  referenceIn,
  starsIn,
  urlIn,
  wordsToSay,
} from "./sentence-parse";
import { parseDays } from "./intent";
import { isOwnersAnswer } from "../core/source-ref";

const nothing = (ask?: Say): ActionRunOutcome => ({
  created: [],
  blocked: [],
  ...(ask ? { ask } : {}),
});
const why = (error: unknown) => (error instanceof Error ? error.message : "something went wrong");

async function proposalRow(id: string): Promise<ProposalRow | null> {
  const { eq } = await import("drizzle-orm");
  const { db } = await import("../../db");
  const { proposals } = await import("../../db/schema");
  const [row] = await db.select().from(proposals).where(eq(proposals.id, id));
  return (row as ProposalRow | undefined) ?? null;
}

/* ── a Google review reply ── */

interface ReviewCandidate {
  id: string;
  platform: string;
  stars: number | null;
  reviewer: string | null;
  text: string | null;
  draft: string | null;
  reviewed_at: string;
}

/** Pure: which review the sentence means, among those still without a reply. */
export function pickReview(
  text: string,
  open: readonly ReviewCandidate[],
): ReviewCandidate | "tie" | null {
  let pool = [...open];
  const stars = starsIn(text);
  if (stars !== null) pool = pool.filter((r) => r.stars === stars);
  if (pool.length === 0) return null;
  const named = pickByWords(text, pool, (r) => r.reviewer ?? "");
  if (named !== null && named !== "tie") return named;
  if (pool.length === 1) return pool[0]!;
  if (/\b(latest|newest|last|most recent|new)\b/i.test(text)) {
    return [...pool].sort((a, b) => b.reviewed_at.localeCompare(a.reviewed_at))[0]!;
  }
  return "tie";
}

const reviewLabel = (r: ReviewCandidate) =>
  `${r.reviewer ?? "?"} (${r.stars ?? "?"}★, ${r.reviewed_at.slice(0, 10)})`;

const reviewReply: RunAction = async (ctx) => {
  const { and, eq } = await import("drizzle-orm");
  const { db } = await import("../../db");
  const { reviews } = await import("../../db/schema");
  const { replyStates } = await import("../review-desk/post");
  const rows = await db
    .select({
      id: reviews.id,
      platform: reviews.platform,
      stars: reviews.stars,
      reviewer: reviews.reviewer,
      text: reviews.text,
      draft: reviews.draft,
      reviewed_at: reviews.reviewed_at,
    })
    .from(reviews)
    .where(and(eq(reviews.profile_id, ctx.profileId), eq(reviews.platform, "google")));
  const states = await replyStates(ctx.profileId);
  const open = rows.filter((r) => !states.has(r.id) || states.get(r.id) === "failed");
  const review = pickReview(ctx.text, open);
  if (review === null) return nothing({ key: "lex.do.reviewNone" });
  if (review === "tie") {
    return nothing({
      key: "lex.do.which",
      values: { options: open.slice(0, 6).map(reviewLabel).join("; ") },
    });
  }
  let words = wordsToSay(ctx.text) ?? review.draft;
  if (!words) {
    const { draftReviewReply } = await import("../review-desk/draft");
    const drafted = await draftReviewReply({ profileId: ctx.profileId, reviewId: review.id });
    if (!drafted.drafted)
      return nothing({ key: "lex.do.failed", values: { why: drafted.message } });
    words = drafted.review.draft;
  }
  if (!words) return nothing({ key: "lex.do.reviewNone" });
  const show = [`${reviewLabel(review)}: “${(review.text ?? "").slice(0, 200)}”\n→ ${words}`];
  if (!ctx.onWord || ctx.userId === null) {
    return { created: [], blocked: [], show, notes: [{ key: "lex.do.reviewOnScreen" }] };
  }
  if (ctx.showFirst !== false) {
    // Not posted: it waits for the press, which posts these words and no others.
    return { created: [], blocked: [], show, reply: { review_id: review.id, words } };
  }
  const { approveGoogleReply } = await import("../review-desk/post");
  try {
    const posted = await approveGoogleReply({
      profileId: ctx.profileId,
      reviewId: review.id,
      userId: ctx.userId,
      text: words,
    });
    const note: Say =
      posted.result === "posted"
        ? { key: "lex.do.posted" }
        : posted.result === "waiting"
          ? { key: "lex.do.held", values: { why: posted.message } }
          : { key: "lex.do.failed", values: { why: posted.message } };
    return { created: [], blocked: [], show, notes: [note] };
  } catch (error) {
    return {
      created: [],
      blocked: [],
      show,
      notes: [{ key: "lex.do.failed", values: { why: why(error) } }],
    };
  }
};

/* ── an answer to a comment or a message (TASKS-TEDI 190) ── */

/**
 * The newest one that waits. Its answer is written on the Messages screen and
 * read there: chat says where it is, never the words or the name, because a
 * person who wrote can be erased and a conversation with Lex is kept.
 */
const socialReply: RunAction = async (ctx) => {
  const { answerOnYes, exactAnswer, writeAnswer } = await import("../support-desk/social-answer");
  const { threadProblem, waitsOnly } = await import("../support-desk/social-rules");
  const { SUPPORT_WORDS, outcomeNoteWords, draftRefusalWords, supportErrorWords } =
    await import("../support-desk/words");
  const tr = trFor(ctx.locale, SUPPORT_WORDS);
  const say = (said: string | null) => outcomeNoteWords(said, tr, ctx.locale) ?? "";
  const failed = (error: unknown): Say => ({
    key: "lex.do.failed",
    values: { why: supportErrorWords(why(error), tr, ctx.locale) },
  });
  try {
    const written = await writeAnswer({
      profileId: ctx.profileId,
      text: ctx.text,
      words: wordsToSay(ctx.text),
      now: ctx.now,
    });
    if (written.kind === "none") return nothing({ key: "lex.do.socialNone" });
    if (written.kind === "not_written") {
      const refusal = written.draft
        ? draftRefusalWords(written.why, tr, ctx.locale)
        : supportErrorWords(written.why, tr, ctx.locale);
      return nothing({ key: "lex.do.failed", values: { why: refusal } });
    }
    const { view, reply_id } = written;
    const held = view.hold !== null && !waitsOnly(view.hold) ? view.hold : null;
    const problem = threadProblem(view.state, view.area, ctx.now);
    if (held !== null || problem !== null) {
      // It can't go from here: the words wait on the screen, to be copied.
      const { holdWords } = await import("../execution/outlook");
      const said =
        held === null
          ? say(problem)
          : holdWords(held, trFor(ctx.locale, "outlookWords"), ctx.locale, "reply");
      return {
        created: [],
        blocked: [],
        notes: [{ key: "lex.do.socialByHand", values: { why: said } }],
      };
    }
    if (!ctx.onWord || ctx.userId === null) {
      return { created: [], blocked: [], notes: [{ key: "lex.do.socialOnScreen" }] };
    }
    if (ctx.showFirst !== false) return { created: [], blocked: [], reply: { reply_id } };
    const exact = await exactAnswer(ctx.profileId, reply_id, ctx.now);
    if (!exact) return nothing({ key: "lex.do.socialNone" });
    const sent = await answerOnYes({
      profileId: ctx.profileId,
      replyId: reply_id,
      userId: ctx.userId,
      text: exact.text,
      seen: exact.last_in_id,
    });
    const note: Say =
      sent.status === "sent"
        ? { key: "lex.do.sent" }
        : {
            key: sent.status === "approved" ? "lex.do.held" : "lex.do.failed",
            values: { why: say(sent.note) },
          };
    return { created: [], blocked: [], notes: [note] };
  } catch (error) {
    return nothing(failed(error));
  }
};

/* ── publishing a drafted post ── */

interface PostCandidate {
  id: string;
  title: string;
  scheduled_for: string | null;
  platform: string | null;
}

const WEEKDAY = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

/** Pure: the drafted post the sentence names, by its day (the next 14 days) or its title. */
export function pickPost(
  text: string,
  drafted: readonly PostCandidate[],
  now: Date,
): PostCandidate | "tie" | null {
  const days = parseDays(text);
  const today = now.toISOString().slice(0, 10);
  const horizon = new Date(now.getTime() + 14 * 86_400_000).toISOString().slice(0, 10);
  let pool = [...drafted];
  if (days.length > 0) {
    pool = pool.filter((p) => {
      if (!p.scheduled_for || p.scheduled_for < today || p.scheduled_for > horizon) return false;
      const wd = WEEKDAY[new Date(`${p.scheduled_for}T12:00:00Z`).getUTCDay()];
      return wd !== undefined && (days as readonly string[]).includes(wd);
    });
  } else if (/\b(today)\b/i.test(text)) {
    pool = pool.filter((p) => p.scheduled_for === today);
  } else if (/\b(tomorrow)\b/i.test(text)) {
    const tomorrow = new Date(now.getTime() + 86_400_000).toISOString().slice(0, 10);
    pool = pool.filter((p) => p.scheduled_for === tomorrow);
  }
  const named = pickByWords(text, pool, (p) => p.title);
  if (named !== null) return named;
  if (pool.length === 1) return pool[0]!;
  return pool.length === 0 ? null : "tie";
}

/** What a yes to a TikTok post through the posting service covers: its words, settings and music terms. */
async function tiktokShown(
  ctx: RunContext,
  created: readonly ProposalRow[],
  items: readonly { id: string; body: string; disclosure: string }[],
): Promise<string[]> {
  const { tiktokSeen } = await import("../content/tiktok-publish");
  const { publishCaption } = await import("../execution/providers/meta");
  const seen = Object.values(await tiktokSeen(ctx.profileId, created));
  return seen.flatMap((s) => {
    const item = items.find((i) => i.id === s.item_id);
    return [
      ...(item ? [publishCaption(item)] : []),
      tiktokSettingsLine(s.settings, trFor(ctx.locale, "proposals")),
      `${trFor(ctx.locale, "content")("tiktok.declaration")} ${TIKTOK_MUSIC_TERMS}`,
    ];
  });
}

const publishPost: RunAction = async (ctx) => {
  const { contentQueue } = await import("../content/produce");
  const items = await contentQueue(ctx.profileId);
  const drafted = items
    .filter((i) => i.status === "drafted" && (i.kind === "post" || i.kind === "video"))
    .map((i) => ({
      id: i.id,
      title: i.title,
      scheduled_for: i.scheduled_for,
      platform: i.platform,
    }));
  const post = pickPost(ctx.text, drafted, ctx.now);
  if (post === null) return nothing({ key: "lex.do.postNone" });
  if (post === "tie") {
    return nothing({
      key: "lex.do.which",
      values: {
        options: drafted
          .slice(0, 6)
          .map((p) => `“${p.title}” (${p.scheduled_for ?? "?"})`)
          .join("; "),
      },
    });
  }
  const { proposePublishing } = await import("../content/publish");
  const run = await proposePublishing(
    ctx.profileId,
    [post.id],
    ctx.limitLlm ? { limitLlm: ctx.limitLlm } : {},
  );
  const skipped = run.skipped.find((s) => s.item_id === post.id);
  if (run.created.length === 0 && skipped) {
    return nothing({ key: "lex.do.failed", values: { why: skipped.reason } });
  }
  return {
    created: run.created,
    blocked: [],
    show: [
      `“${post.title}” → ${post.platform ?? "?"}, ${post.scheduled_for ?? ""}`.trim(),
      ...(await tiktokShown(ctx, run.created, items)),
    ],
  };
};

/* ── a change to the website's text ── */

const siteChange: RunAction = async (ctx) => {
  const change = quotedChange(ctx.text);
  if (!change) return nothing({ key: "lex.do.siteHow" });
  let url = urlIn(ctx.text);
  if (!url) {
    const { readCurrentField } = await import("../profile/field-store");
    const f = await readCurrentField<unknown>(ctx.profileId, "presence.website_url");
    // "none" (2.1.2.1) is no address.
    url =
      isOwnersAnswer(f) && typeof f.value === "string" && addressIn(f.value) !== null
        ? f.value
        : null;
  }
  if (!url) return nothing({ key: "lex.do.siteNoUrl" });
  const { proposeSiteChange } = await import("../site/changes");
  let proposal: ProposalRow;
  try {
    proposal = await proposeSiteChange(ctx.profileId, {
      url,
      find: change.find,
      replace: change.replace,
      ...(ctx.limitLlm ? { limitLlm: ctx.limitLlm } : {}),
    });
  } catch (error) {
    return nothing({ key: "lex.do.failed", values: { why: why(error) } });
  }
  const show = [`${url}\n“${change.find}” → “${change.replace}”`];
  if (proposal.status === "blocked") return { created: [], blocked: [proposal], show };
  return {
    created: [proposal],
    blocked: [],
    show,
    after: async (ids) => {
      if (!ids.includes(proposal.id)) return { notes: [], show: [] };
      const { applySiteChange } = await import("../site/apply");
      try {
        const applied = await applySiteChange({
          proposalId: proposal.id,
          expectedProfileId: ctx.profileId,
        });
        return {
          notes: [
            applied.rolled_back ? { key: "lex.do.siteRolledBack" } : { key: "lex.do.siteApplied" },
          ],
          show: [],
        };
      } catch (error) {
        return { notes: [{ key: "lex.do.failed", values: { why: why(error) } }], show: [] };
      }
    },
  };
};

/* ── a purchase order from a reorder suggestion ── */

const purchaseOrder: RunAction = async (ctx) => {
  const { loadCover } = await import("../stock/cover-load");
  const { poDrafts, proposePurchaseOrder } = await import("../purchasing/propose");
  const view = await loadCover(ctx.accountId, ctx.profileId, ctx.now);
  const { drafts } = await poDrafts(ctx.profileId, view);
  const live = drafts.filter((d) => d.lines.length > 0);
  if (live.length === 0) return nothing({ key: "lex.do.poNone" });
  const picked =
    pickByWords(itemWords(ctx.text), live, (d) =>
      itemWords(`${d.supplier.name} ${d.lines.map((l) => l.name).join(" ")}`),
    ) ?? (live.length === 1 ? live[0]! : "tie");
  if (picked === "tie") {
    return nothing({
      key: "lex.do.which",
      values: { options: live.map((d) => d.supplier.name).join("; ") },
    });
  }
  if (picked.open) {
    return nothing({
      key: "lex.do.poOpen",
      values: { supplier: picked.supplier.name, number: picked.open.number },
    });
  }
  if (!picked.email)
    return nothing({ key: "lex.do.poNoEmail", values: { supplier: picked.supplier.name } });
  // "Order 40 more mugs" is 40 mugs and nothing else, not the suggested order.
  const amounts = amountsFor(ctx.text, picked.lines);
  if (amounts === "unknown") {
    return nothing({
      key: "lex.do.which",
      values: { options: picked.lines.map((l) => l.name).join("; ") },
    });
  }
  let proposal: ProposalRow;
  try {
    proposal = await proposePurchaseOrder({
      profileId: ctx.profileId,
      supplierId: picked.supplier.id,
      email: picked.email,
      ...(amounts === null ? {} : { quantities: amounts, include: Object.keys(amounts) }),
      view,
      now: ctx.now,
      ...(ctx.limitLlm ? { limitLlm: ctx.limitLlm } : {}),
    });
  } catch (error) {
    return nothing({ key: "lex.do.failed", values: { why: why(error) } });
  }
  const show = [
    `${picked.supplier.name} <${picked.email}>\n` +
      picked.lines
        .filter((l) => amounts === null || Object.hasOwn(amounts, l.key))
        .map((l) => `• ${l.name} × ${amounts?.[l.key] ?? l.suggested}`)
        .join("\n"),
  ];
  if (proposal.status === "blocked") return { created: [], blocked: [proposal], show };
  return {
    created: [proposal],
    blocked: [],
    show,
    after: async (ids) => {
      if (!ids.includes(proposal.id)) return { notes: [], show: [] };
      const { sendPurchaseOrderNow } = await import("../purchasing/send");
      try {
        const sent = await sendPurchaseOrderNow({
          profileId: ctx.profileId,
          proposalId: proposal.id,
          ...(ctx.userId ? { userId: ctx.userId } : {}),
        });
        return {
          notes: [
            sent.result === "sent"
              ? { key: "lex.do.sent" }
              : { key: "lex.do.held", values: { why: sent.message ?? sent.result } },
          ],
          show: [],
        };
      } catch (error) {
        return { notes: [{ key: "lex.do.failed", values: { why: why(error) } }], show: [] };
      }
    },
  };
};

/* ── a payment prepared for the owner's bank (owner only, rule 26 amended) ── */

/** Pure: what a payment sentence gives, and what it still lacks. */
export function readPayment(text: string, now: Date) {
  const iban = ibanIn(text);
  const amount = moneyIn(text);
  const payee = payeeIn(text);
  const reference = referenceIn(text);
  const missing = [
    ...(iban ? [] : ["iban"]),
    ...(amount ? [] : ["amount"]),
    ...(payee ? [] : ["payee"]),
    ...(reference ? [] : ["reference"]),
  ];
  return {
    iban,
    amount,
    payee,
    reference,
    execution_date: now.toISOString().slice(0, 10),
    missing,
  };
}

const preparedPayment: RunAction = async (ctx) => {
  const p = readPayment(ctx.text, ctx.now);
  if (p.missing.length > 0 || !p.iban || !p.amount || !p.reference) {
    return nothing({ key: "lex.do.payNeeds" });
  }
  const { draftPaymentProposal, payableThings } = await import("../payments/store");
  const { maskIban } = await import("../payments/iban");
  const things = await payableThings(ctx.profileId);
  const supplier = pickByWords(p.payee ?? "", things.suppliers, (s) => s.name ?? "");
  const pays =
    supplier !== null && supplier !== "tie"
      ? { kind: "supplier" as const, supplier_id: supplier.id }
      : { kind: "other" as const };
  let outcome: { proposal_id: string; status: "pending" | "blocked" };
  try {
    outcome = await draftPaymentProposal({
      profileId: ctx.profileId,
      accountId: ctx.accountId,
      input: {
        payee_name: p.payee,
        iban: p.iban,
        amount: p.amount,
        reference: p.reference,
        execution_date: p.execution_date,
        pays,
      },
      now: ctx.now,
      ...(ctx.limitLlm ? { limitLlm: ctx.limitLlm } : {}),
    });
  } catch (error) {
    return nothing({ key: "lex.do.failed", values: { why: why(error) } });
  }
  const row = await proposalRow(outcome.proposal_id);
  if (!row) return nothing();
  const { formatMoney } = await import("../core/currency-table");
  const show = [
    `${p.payee ?? ""}, ${maskIban(p.iban)}\n${formatMoney(p.amount)} ${p.amount.currency} · ${p.reference}`,
  ];
  return outcome.status === "blocked"
    ? { created: [], blocked: [row], show }
    : { created: [row], blocked: [], show, notes: [{ key: "lex.do.payBank" }] };
};

/* ── letting Lex act on its own: the Trust Ladder (D21) ── */

const promoteStation: RunAction = async (ctx) => {
  if (!ctx.onWord || ctx.userId === null) return nothing({ key: "lex.do.ladderOnScreen" });
  const { ladderOverview } = await import("../ladder/overview");
  const overview = await ladderOverview(ctx.profileId, ctx.accountId, ctx.now);
  const row = pickByWords(
    ctx.text,
    overview.rows,
    (r) => `${r.label} ${r.capability.replace(/_/g, " ")}`,
  );
  if (row === null || row === "tie") {
    return nothing({
      key: "lex.do.which",
      values: { options: overview.rows.map((r) => r.label).join("; ") },
    });
  }
  const alone =
    /\b(on (its|your) own|automatically|without (asking|my (ok|approval|yes))|autopilot|station ?4)\b/i.test(
      ctx.text,
    );
  const to = Math.min(alone ? 4 : row.station + 1, row.ceiling);
  if (to <= row.station) {
    return nothing({
      key: "lex.do.ladderTop",
      values: { capability: row.label, station: row.station },
    });
  }
  const { changeStation, confirmPromotion, requestPromotion } = await import("../ladder/promotion");
  try {
    // One step at a time, as the ladder requires; to 4 through its request and confirm.
    let station = row.station;
    while (station < to) {
      const next = (station + 1) as 2 | 3 | 4;
      if (next < 4) {
        const e = await changeStation({
          profileId: ctx.profileId,
          accountId: ctx.accountId,
          capability: row.capability,
          to: next,
          by: ctx.userId,
          reason: `asked in chat: ${ctx.text.slice(0, 200)}`,
        });
        if (!e.eligible) return notYet(row.label, e.checks);
      } else {
        const req = await requestPromotion({
          profileId: ctx.profileId,
          accountId: ctx.accountId,
          capability: row.capability,
          by: ctx.userId,
          now: ctx.now,
        });
        if (!req.eligibility.eligible) return notYet(row.label, req.eligibility.checks);
        await confirmPromotion({
          profileId: ctx.profileId,
          accountId: ctx.accountId,
          requestId: req.request_id,
          by: ctx.userId,
          now: ctx.now,
        });
      }
      station = next;
    }
    return {
      ...nothing({ key: "lex.do.ladderDone", values: { capability: row.label, station: to } }),
      made: {
        slot: row.capability,
        line: { key: "lex.shown.line.promote", values: { capability: row.label, station: to } },
      },
    };
  } catch (error) {
    return nothing({ key: "lex.do.failed", values: { why: why(error) } });
  }
};

function notYet(
  label: string,
  checks: readonly { met: boolean; detail: string }[],
): ActionRunOutcome {
  const unmet = checks.filter((c) => !c.met).map((c) => c.detail);
  return nothing({
    key: "lex.do.ladderNotYet",
    values: { capability: label, reasons: unmet.join("; ") },
  });
}

/* ── which purchase order a sentence names (for cancelling, LX-O3) ── */

export function pickOrder<T extends { number: string; supplier: string }>(
  text: string,
  orders: readonly T[],
): T | "tie" | null {
  const n = orderNumberIn(text);
  if (n !== null) {
    const byNumber = orders.filter(
      (o) => o.number.replace(/\D/g, "").replace(/^0+/, "") === n.replace(/^0+/, ""),
    );
    if (byNumber.length === 1) return byNumber[0]!;
  }
  const named = pickByWords(text, orders, (o) => o.supplier);
  if (named !== null) return named;
  return orders.length === 1 ? orders[0]! : orders.length === 0 ? null : "tie";
}

/* ── cancelling or changing a sent purchase order (LX-O3) ── */

const cancelOrder: RunAction = async (ctx) => {
  const { listPurchaseOrders } = await import("../purchasing/send");
  const sent = (await listPurchaseOrders(ctx.profileId, 50, ctx.now)).filter(
    (o) => o.sent === true,
  );
  if (sent.length === 0) return nothing({ key: "lex.do.cancelNone" });
  const order = pickOrder(ctx.text, sent);
  if (order === null || order === "tie") {
    return nothing({
      key: "lex.do.which",
      values: {
        options: sent
          .slice(0, 6)
          .map((o) => `${o.number} (${o.supplier})`)
          .join("; "),
      },
    });
  }
  const replaced = /\b(change|edit|amend|modify|update|instead)\b/i.test(ctx.text);
  const reason = /\b(?:because|since|as)\s+(.{3,300})$/i.exec(ctx.text)?.[1]?.trim() ?? null;
  const { proposePoCancellation, sendPoCancellationNow } = await import("../purchasing/cancel");
  let proposal: ProposalRow;
  try {
    proposal = await proposePoCancellation({
      profileId: ctx.profileId,
      poProposalId: order.id,
      reason,
      replaced,
      now: ctx.now,
      ...(ctx.limitLlm ? { limitLlm: ctx.limitLlm } : {}),
    });
  } catch (error) {
    return nothing({ key: "lex.do.failed", values: { why: why(error) } });
  }
  const show = [`${order.number} → ${order.supplier}${reason ? `\n${reason}` : ""}`];
  if (proposal.status === "blocked") return { created: [], blocked: [proposal], show };
  return {
    created: [proposal],
    blocked: [],
    show,
    ...(replaced ? { notes: [{ key: "lex.do.cancelThenOrder" }] } : {}),
    after: async (ids) => {
      if (!ids.includes(proposal.id)) return { notes: [], show: [] };
      try {
        const sentNow = await sendPoCancellationNow({
          profileId: ctx.profileId,
          proposalId: proposal.id,
          ...(ctx.userId ? { userId: ctx.userId } : {}),
        });
        return {
          notes: [
            sentNow.result === "sent"
              ? { key: "lex.do.sent" }
              : { key: "lex.do.held", values: { why: sentNow.message ?? sentNow.result } },
          ],
          show: [],
        };
      } catch (error) {
        return { notes: [{ key: "lex.do.failed", values: { why: why(error) } }], show: [] };
      }
    },
  };
};

export const SENTENCE_RUNNERS = {
  cancel_order: cancelOrder,
  review_reply: reviewReply,
  social_reply: socialReply,
  publish_post: publishPost,
  site_change: siteChange,
  purchase_order: purchaseOrder,
  prepared_payment: preparedPayment,
  promote_station: promoteStation,
} satisfies Record<string, RunAction>;

export type { RunContext };
