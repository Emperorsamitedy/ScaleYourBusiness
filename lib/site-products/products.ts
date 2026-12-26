// "Check on my website" against the database (TASKS-TEDI 50): where a
// business's products can be read from, a reading kept while the person looks
// it over, and the ones they tick written as facts.
//
// Reading writes no fact. The reading is kept on the server (product_reads),
// so what is saved later is what was read, with its page and its time, and
// not what a browser says was read. Only "Add these" writes: the product
// rows, their names and prices and the list's own answer, in one
// transaction. A value left as it was read is recorded as read from that
// page; one the person changed is theirs.

import { and, count, desc, eq, gte, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { DbTx } from "../../db";
import { db } from "../../db";
import {
  connections,
  decisionLog,
  fieldRecords,
  metricObservations,
  offers,
  productReads,
} from "../../db/schema";
import { mappingKey } from "../connectors/mapping";
import { notOnSale } from "../connectors/item-status";
import { getProvider } from "../connectors/registry";
import type { ProviderId } from "../connectors/scopes";
import { isProviderId } from "../connectors/scopes";
import { decryptSecret } from "../connectors/secrets";
import type { Field } from "../core/field";
import { createField } from "../core/field";
import { connectorId, fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { logSafeError } from "../core/log-safe";
import type { SourceRef } from "../core/source-ref";
import { ownerConfidence } from "../intake/basis";
import type { InputSpec } from "../interviewer/harness/answers";
import { coerceParsedValue } from "../parser/coerce";
import { fieldToRow } from "../profile/field-codec";
import { hashFieldPayload, runFieldValidation, writeField } from "../profile/field-store";
import { siteHost } from "./parse";
import { productModel } from "./model";
import type { ProductModel, SiteRead } from "./read";
import { readNextPages, readSiteProducts } from "./read";
import type { FoundProduct, ProductPick, ProductSources, ProductsView, ReadWhy } from "./types";
import { SITE_PRODUCT_LIMITS, nameKey } from "./types";

/** data-model §8.1: the business's own page, which the person looked over before adding it. */
export const OWN_SITE_CONFIDENCE = 0.7;
const CONNECTOR_CONFIDENCE = 0.95;
/** A reading is added to within the day it was made, or read again. */
const READ_LIFE_MS = 24 * 60 * 60_000;

/** The field the product list writes (bank 3.1), for marking what is on it already. */
const LIST_KEY = "offers";

/** What product_reads.products holds. */
interface HeldRead {
  items: FoundProduct[];
  beyond: number;
  rest: string[];
  unsure?: boolean;
}

/**
 * How long a reading may hold its business's place: the route's own limit
 * (app/api/intake/products maxDuration). One cut off mid-way frees it then.
 */
export const RUN_MS = 120_000;

export class ProductReadError extends Error {
  constructor(readonly why: ReadWhy) {
    super(`products not read: ${why}`);
    this.name = "ProductReadError";
  }
}

/**
 * The product list as it last stood, a reopened answer's included, and the
 * names on it by their key.
 */
async function theList(
  profileId: string,
  writesTo: string,
  tx: DbTx | typeof db = db,
): Promise<{ ids: string[]; names: Set<string> }> {
  const [last] = await tx
    .select({ value: fieldRecords.value })
    .from(fieldRecords)
    .where(
      and(
        eq(fieldRecords.profile_id, profileId),
        eq(fieldRecords.field_key, writesTo),
        sql`jsonb_exists(${fieldRecords.value}, 'entity_ids')`,
      ),
    )
    .orderBy(desc(fieldRecords.recorded_at))
    .limit(1);
  const said = (last?.value as { entity_ids?: unknown } | undefined)?.entity_ids;
  const before = Array.isArray(said) ? said.filter((x): x is string => typeof x === "string") : [];
  if (before.length === 0) return { ids: [], names: new Set() };
  const there = new Set(
    (
      await tx
        .select({ id: offers.id })
        .from(offers)
        .where(and(eq(offers.profile_id, profileId), inArray(offers.id, before)))
    ).map((o) => o.id),
  );
  const ids = before.filter((id) => there.has(id));
  const named = await tx
    .select({ value: fieldRecords.value })
    .from(fieldRecords)
    .where(
      and(
        eq(fieldRecords.profile_id, profileId),
        inArray(
          fieldRecords.field_key,
          ids.map((id) => `offers.${id}.name`),
        ),
        isNull(fieldRecords.superseded_at),
      ),
    );
  return {
    ids,
    names: new Set(named.flatMap((r) => (typeof r.value === "string" ? [nameKey(r.value)] : []))),
  };
}

/** A connected shop that can list its products. */
async function connectedShop(accountId: string) {
  const rows = await db
    .select()
    .from(connections)
    .where(
      and(
        eq(connections.account_id, accountId),
        eq(connections.purpose, "measure"),
        eq(connections.status, "connected"),
        isNotNull(connections.encrypted_secret),
      ),
    );
  for (const row of rows) {
    if (!isProviderId(row.provider)) continue;
    const provider = getProvider(row.provider);
    if (provider.listPriced) return { row, provider };
  }
  return null;
}

export async function productSources(
  accountId: string,
  profileId: string,
): Promise<ProductSources> {
  const [shop, [site]] = await Promise.all([
    connectedShop(accountId),
    db
      .select({ value: fieldRecords.value })
      .from(fieldRecords)
      .where(
        and(
          eq(fieldRecords.profile_id, profileId),
          eq(fieldRecords.field_key, "presence.website_url"),
          eq(fieldRecords.status, "answered"),
          isNull(fieldRecords.superseded_at),
        ),
      ),
  ]);
  return {
    website: typeof site?.value === "string" ? site.value : null,
    shop: shop ? { id: shop.provider.id, label: shop.provider.label } : null,
  };
}

async function readShop(
  accountId: string,
): Promise<{ provider: ProviderId; label: string; read: SiteRead }> {
  const shop = await connectedShop(accountId);
  if (!shop) throw new ProductReadError("shop");
  const { row, provider } = shop;
  // The shop's currency as its own orders carry it: WooCommerce's product list names none.
  const [latest] = await db
    .select({ currency: metricObservations.currency })
    .from(metricObservations)
    .where(
      and(
        eq(metricObservations.connection_id, row.id),
        eq(metricObservations.metric_key, "revenue.daily"),
        isNotNull(metricObservations.currency),
      ),
    )
    .orderBy(desc(metricObservations.period_date))
    .limit(1);
  try {
    const priced = await provider.listPriced!(
      decryptSecret(row.encrypted_secret as string),
      { currency: latest?.currency ?? null },
      SITE_PRODUCT_LIMITS.products,
    );
    const products = priced
      .filter((p) => notOnSale(p.status) === null && nameKey(p.title) !== "")
      .map((p) => ({
        name: p.title.slice(0, SITE_PRODUCT_LIMITS.name_chars),
        url: null,
        price: p.price,
        from: p.price !== null && p.from,
        ref: p.ref,
      }));
    const read: SiteRead =
      products.length === 0 ? { why: "none" } : { why: null, products, beyond: 0, rest: [] };
    return { provider: provider.id, label: provider.label, read };
  } catch (error) {
    console.error(JSON.stringify({ event: "shop_products_failed", ...logSafeError(error) }));
    throw new ProductReadError("shop");
  }
}

const view = (
  row: { id: string; from: string },
  held: HeldRead,
  listed: ReadonlySet<string>,
): ProductsView => ({
  read_id: row.id,
  from: row.from,
  found: held.items.length + held.beyond + held.rest.length,
  left: held.rest.length,
  unsure: held.unsure === true,
  products: held.items.map((p) => ({ ...p, listed: listed.has(nameKey(p.name)) })),
});

/**
 * One reading at a time for a business: it opens up to a hundred pages. Its
 * row says it is running (running_until), so nothing of the database is held
 * while a slow site is read. `start` gives the row's id.
 */
async function alone<R extends { id: string }, T>(
  profileId: string,
  now: Date,
  start: (tx: DbTx) => Promise<R>,
  run: (row: R) => Promise<T>,
): Promise<T> {
  const row = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`product-read:${profileId}`}))`);
    const [running] = await tx
      .select({ id: productReads.id })
      .from(productReads)
      .where(
        and(
          eq(productReads.profile_id, profileId),
          gte(productReads.running_until, now.toISOString()),
        ),
      )
      .limit(1);
    if (running) throw new ProductReadError("busy");
    const started = await start(tx);
    await tx
      .update(productReads)
      .set({ running_until: new Date(now.getTime() + RUN_MS).toISOString() })
      .where(eq(productReads.id, started.id));
    return started;
  });
  try {
    return await run(row);
  } finally {
    await db.update(productReads).set({ running_until: null }).where(eq(productReads.id, row.id));
  }
}

/** Read the products from the website, or from the connected shop. */
export async function readProducts(args: {
  accountId: string;
  profileId: string;
  /** The business's reporting currency: only to tell which dollar a "$" is. */
  currency: string;
  from: { website: string } | { shop: true };
  read?: typeof readSiteProducts;
  model?: ProductModel;
  now?: Date;
}): Promise<ProductsView> {
  const now = args.now ?? new Date();
  const { profileId, accountId } = args;
  const site = "website" in args.from ? args.from.website.trim().slice(0, 300) : null;
  const start = async (tx: DbTx): Promise<{ id: string }> => {
    const since = new Date(now.getTime() - 24 * 60 * 60_000).toISOString();
    const [mine] = await tx
      .select({ n: count() })
      .from(productReads)
      .where(and(eq(productReads.profile_id, profileId), gte(productReads.read_at, since)));
    const [all] = await tx
      .select({ n: count() })
      .from(productReads)
      .where(gte(productReads.read_at, since));
    if (
      (mine?.n ?? 0) >= SITE_PRODUCT_LIMITS.reads_per_day ||
      (all?.n ?? 0) >= SITE_PRODUCT_LIMITS.reads_per_day_all
    ) {
      throw new ProductReadError("cap");
    }
    // The row is written first: a reading that finds nothing counts too. The
    // earlier ones are let go of; only the newest can be added from.
    await tx
      .update(productReads)
      .set({ products: null })
      .where(and(eq(productReads.profile_id, profileId), isNotNull(productReads.products)));
    const [row] = await tx
      .insert(productReads)
      .values({ profile_id: profileId, source: "site", url: site, read_at: now.toISOString() })
      .returning({ id: productReads.id });
    return row!;
  };
  return alone(profileId, now, start, async ({ id }) => {
    let from: string;
    let read: SiteRead;
    if (site === null) {
      const shop = await readShop(accountId);
      ({ label: from, read } = shop);
      await db.update(productReads).set({ source: shop.provider }).where(eq(productReads.id, id));
    } else {
      read = await (args.read ?? readSiteProducts)({
        website: site,
        currency: args.currency,
        model: args.model ?? productModel(accountId, args.currency),
      });
      from = read.why === null ? siteHost(new URL(read.products[0]?.url ?? "")) : site;
    }
    if (read.why !== null) throw new ProductReadError(read.why);
    const held: HeldRead = {
      items: read.products,
      beyond: read.beyond,
      rest: read.rest,
      ...(read.unsure ? { unsure: true } : {}),
    };
    await db.update(productReads).set({ products: held }).where(eq(productReads.id, id));
    return view({ id, from }, held, (await theList(profileId, LIST_KEY)).names);
  });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** This business's own reading, still to be added from; null for any other. */
async function openRead(profileId: string, id: unknown, now: Date, tx: DbTx | typeof db = db) {
  if (typeof id !== "string" || !UUID.test(id)) return null;
  const [row] = await tx
    .select()
    .from(productReads)
    .where(
      and(
        eq(productReads.id, id),
        eq(productReads.profile_id, profileId),
        isNull(productReads.used_at),
        isNotNull(productReads.products),
        gte(productReads.read_at, new Date(now.getTime() - READ_LIFE_MS).toISOString()),
      ),
    );
  return row ? { row, held: row.products as unknown as HeldRead } : null;
}

/** The product pages the reading had no room for: the next ones, added to it. */
export async function readMoreProducts(args: {
  profileId: string;
  readId: unknown;
  read?: typeof readNextPages;
  now?: Date;
}): Promise<ProductsView> {
  const now = args.now ?? new Date();
  const start = async (tx: DbTx) => {
    const open = await openRead(args.profileId, args.readId, now, tx);
    if (!open) throw new ProductReadError("failed");
    return { ...open, id: open.row.id };
  };
  return alone(args.profileId, now, start, async ({ row, held }) => {
    const next = await (args.read ?? readNextPages)({ rest: held.rest });
    // What is on the screen keeps its place: new ones only ever follow.
    const known = new Set(held.items.map((p) => nameKey(p.name)));
    const items = [...held.items, ...next.products.filter((p) => !known.has(nameKey(p.name)))];
    const grown: HeldRead = {
      ...held,
      items: items.slice(0, SITE_PRODUCT_LIMITS.products),
      beyond: held.beyond + Math.max(0, items.length - SITE_PRODUCT_LIMITS.products),
      rest: next.rest,
    };
    // Added from meanwhile, or let go of for a newer reading: nothing is put back.
    await db
      .update(productReads)
      .set({ products: grown })
      .where(and(eq(productReads.id, row.id), isNotNull(productReads.products)));
    const from = siteHost(new URL(held.items[0]?.url ?? row.url ?? ""));
    return view({ id: row.id, from }, grown, (await theList(args.profileId, LIST_KEY)).names);
  });
}

/* ── adding ── */

type OfferKind = (typeof offers.$inferInsert)["kind"];

/** identity.sells → the kind of product row, as the interview files it. */
const KIND_OF: Readonly<Record<string, OfferKind>> = {
  physical_products: "physical",
  services: "service",
  software: "digital",
  digital_products: "digital",
  subscriptions: "subscription",
  marketplace_access: "marketplace_access",
};

export interface AddedProducts {
  /** The whole list now: what was on it, then what was added. */
  entity_ids: string[];
  added: number;
  detail: string[];
}

/** A refusal in the interview's own shape (lib/intake/service maps it). */
const refuse = (code: string, message: string): never => {
  throw Object.assign(new Error(message), { status: 422, code, values: {} });
};

/**
 * Write the ticked products, all or none. Called by the interview's own list
 * answer (lib/intake/entities), so whether the question may be answered is
 * decided there, once.
 */
export async function addReadProducts(args: {
  profileId: string;
  /** The list question's field ("offers"). */
  writesTo: string;
  readId: unknown;
  picks: unknown;
  /** Names typed on the form in the same go: never added a second time. */
  typed: readonly string[];
  /** The bank's own price input, to read an edited price as a typed one is. */
  price: InputSpec | null;
  currency: string;
  now?: Date;
}): Promise<AddedProducts> {
  const now = args.now ?? new Date();
  const { profileId } = args;
  if (!Array.isArray(args.picks) || args.picks.length === 0)
    refuse("invalid", "nothing was picked");
  const picks = args.picks as ProductPick[];
  if (picks.length > SITE_PRODUCT_LIMITS.products) refuse("invalid", "too many products");

  const out = await db.transaction(async (tx) => {
    const open = await openRead(profileId, args.readId, now, tx);
    if (!open) return refuse("read_gone", "that reading is no longer here: read the site again");
    const { row, held } = open;
    // Taken once: two presses at the same moment can't both add.
    const [taken] = await tx
      .update(productReads)
      .set({ used_at: now.toISOString(), products: null })
      .where(and(eq(productReads.id, row.id), isNull(productReads.used_at)))
      .returning({ id: productReads.id });
    if (!taken) return refuse("read_gone", "that reading was already added");

    const list = await theList(profileId, args.writesTo, tx);
    const seen = new Set([...list.names, ...args.typed.map(nameKey)]);
    const readAt = isoDateTime(new Date(row.read_at).toISOString());
    const at = isoDateTime(now.toISOString());
    const shop = row.source === "site" ? null : row.source;
    const sourceOf = (p: FoundProduct): SourceRef =>
      shop !== null
        ? { kind: "connector", connector_id: connectorId(shop) }
        : { kind: "web_research", researched_url: p.url ?? row.url ?? "" };
    const readField = (key: string, value: unknown, p: FoundProduct, note: string | null) =>
      createField<unknown>({
        id: fieldId(key),
        value,
        status: "answered",
        confidence: shop !== null ? CONNECTOR_CONFIDENCE : OWN_SITE_CONFIDENCE,
        source: sourceOf(p),
        observed_at: readAt,
        recorded_at: at,
        note,
      });
    const ownField = (key: string, value: unknown) =>
      createField<unknown>({
        id: fieldId(key),
        value,
        status: "answered",
        confidence: ownerConfidence("answered", "stated"),
        source: { kind: "owner_input" },
        observed_at: at,
        recorded_at: at,
        note: null,
      });

    const [sells] = await tx
      .select({ value: fieldRecords.value })
      .from(fieldRecords)
      .where(
        and(
          eq(fieldRecords.profile_id, profileId),
          eq(fieldRecords.field_key, "identity.sells"),
          isNull(fieldRecords.superseded_at),
        ),
      );
    const codes = Array.isArray(sells?.value) ? (sells.value as { code?: string }[]) : [];
    const kinds = codes.map((c) => KIND_OF[c.code ?? ""]).filter((k) => k !== undefined);
    const kind: OfferKind = kinds.includes("physical") ? "physical" : (kinds[0] ?? "physical");

    const ids: string[] = [];
    const detail: string[] = [];
    const fields: Field<unknown>[] = [];
    for (const pick of picks) {
      const p = Number.isInteger(pick?.i) ? held.items[pick.i] : undefined;
      if (!p) return refuse("invalid", "that product isn't in the reading");
      const typedName =
        typeof pick.name === "string"
          ? pick.name.replace(/\s+/g, " ").trim().slice(0, SITE_PRODUCT_LIMITS.name_chars)
          : p.name;
      const key = nameKey(typedName);
      if (key === "") return refuse("invalid", "a product needs a name");
      if (seen.has(key)) continue;
      seen.add(key);
      const id = crypto.randomUUID();
      ids.push(id);
      detail.push(typedName);
      fields.push(
        typedName === p.name
          ? readField(`offers.${id}.name`, p.name, p, null)
          : ownField(`offers.${id}.name`, typedName),
      );
      if (pick.price === undefined) {
        if (p.price !== null) {
          const note = p.from ? "the lowest of several prices shown" : null;
          fields.push(readField(`offers.${id}.price`, p.price, p, note));
        }
      } else if (pick.price !== null) {
        const read = coerceParsedValue(
          args.price ?? { type: "money" },
          pick.price,
          [],
          args.currency,
        );
        if (!read.ok) {
          throw Object.assign(new Error(`${typedName}: ${read.reason}`), {
            status: 422,
            code: read.code,
            values: { ...(read.values ?? {}), field: typedName },
          });
        }
        fields.push(ownField(`offers.${id}.price`, read.value));
      }
      // One read from the connected shop is that shop's product, so its sales meet it at once.
      if (shop !== null && p.ref !== undefined) {
        fields.push(
          readField(mappingKey(id, shop), { product_ref: p.ref, label_raw: p.name }, p, null),
        );
      }
    }

    for (const part of chunks(ids, 500)) {
      await tx.insert(offers).values(part.map((id) => ({ id, profile_id: profileId, kind })));
    }
    // The bulk form of writeField for keys that can't exist yet (their ids
    // are new), so nothing is superseded; each still has its log entry (rule 7).
    for (const part of chunks(fields, 500)) {
      const rows = part.map((field) => ({
        ...(fieldToRow(profileId, field) as typeof fieldRecords.$inferInsert),
        id: crypto.randomUUID(),
      }));
      await tx.insert(fieldRecords).values(rows);
      await tx.insert(decisionLog).values(
        part.map((field, i) => ({
          profile_id: profileId,
          actor: field.source.kind === "owner_input" ? ("owner" as const) : ("system" as const),
          kind: "profile_change" as const,
          ref_id: rows[i]!.id,
          payload_hash: hashFieldPayload(profileId, field),
        })),
      );
    }

    const entityIds = [...list.ids, ...ids];
    // Every one picked is typed on the form in this same go: that list is the answer.
    if (entityIds.length === 0) return { entity_ids: [], added: 0, detail };
    const first = held.items[picks[0]!.i] as FoundProduct;
    await writeField(
      profileId,
      readField(
        args.writesTo,
        { entity_ids: entityIds },
        { ...first, url: row.url },
        `${ids.length} products added from what was read`,
      ),
      { tx },
    );
    return { entity_ids: entityIds, added: ids.length, detail };
  });
  await runFieldValidation(profileId, args.writesTo);
  return out;
}

function chunks<T>(all: readonly T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(all.length / size) }, (_, i) =>
    all.slice(i * size, (i + 1) * size),
  );
}
