// What the clips take from the file store in a calendar month: uploads, every
// part counted as one, and bytes sent out. The store's free plan allows 2,000
// and 10 GB for ALL of ScaleX and closes for 30 days when either is passed, so
// new clips stop at 70% of each (./rules monthLimits). What the store itself
// counts can't be asked for, so ScaleX keeps its own count as it goes.

import { eq, sql } from "drizzle-orm";
import { db } from "../../db";
import type { DbOrTx } from "../../db";
import { clipStoreMonths } from "../../db/schema";
import { logSafeError } from "../core/log-safe";
import { ClipError } from "./error";
import { monthFull, monthLimits, serverUploads } from "./rules";
import type { MonthUse } from "./rules";
import type { ClipStore } from "./storage";

/** "2027-01", in UTC, as the store's own month is. */
export const monthOf = (now: Date): string => now.toISOString().slice(0, 7);

export async function monthUse(now = new Date(), tx: DbOrTx = db): Promise<MonthUse> {
  const [row] = await tx
    .select({ uploads: clipStoreMonths.uploads, bytes_out: clipStoreMonths.bytes_out })
    .from(clipStoreMonths)
    .where(eq(clipStoreMonths.month, monthOf(now)));
  return row ?? { uploads: 0, bytes_out: 0 };
}

export async function countMonth(
  use: Partial<MonthUse>,
  now = new Date(),
  tx: DbOrTx = db,
): Promise<void> {
  const uploads = use.uploads ?? 0;
  const bytes_out = use.bytes_out ?? 0;
  if (uploads <= 0 && bytes_out <= 0) return;
  await tx
    .insert(clipStoreMonths)
    .values({ month: monthOf(now), uploads, bytes_out })
    .onConflictDoUpdate({
      target: clipStoreMonths.month,
      set: {
        uploads: sql`${clipStoreMonths.uploads} + ${uploads}`,
        bytes_out: sql`${clipStoreMonths.bytes_out} + ${bytes_out}`,
      },
    });
}

/** No new clip once this month's share is used. Call it under lockRoom. Finished videos still go. */
export async function assertMonth(tx: DbOrTx, now: Date): Promise<void> {
  const use = await monthUse(now, tx);
  if (!monthFull(use)) return;
  // For the team: every business is stopped until the month is over, or the plan is raised.
  console.error(JSON.stringify({ event: "clips_month_full", ...use, max: monthLimits() }));
  throw new ClipError("storeFull", 503);
}

/** The count is never a reason for work on a clip to fail. */
async function note(use: Partial<MonthUse>): Promise<void> {
  try {
    await countMonth(use);
  } catch (error) {
    console.error(JSON.stringify({ event: "clips_count_error", ...logSafeError(error) }));
  }
}

/** The same store, with what ScaleX itself sends to it and takes from it counted. */
export function countedStore(store: ClipStore): ClipStore {
  return {
    ...store,
    async put(pathname, body, contentType) {
      await note({ uploads: 1 });
      return store.put(pathname, body, contentType);
    },
    async save(pathname, file, contentType) {
      const saved = await store.save(pathname, file, contentType);
      await note({ uploads: serverUploads(saved.bytes) });
      return saved;
    },
    async fetchTo(url, file, most) {
      const bytes = await store.fetchTo(url, file, most);
      await note({ bytes_out: bytes });
      return bytes;
    },
  };
}
