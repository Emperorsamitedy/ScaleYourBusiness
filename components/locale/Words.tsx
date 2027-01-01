"use client";

// The words in the browser (lib/i18n/page-words.ts). Every page carries the
// frame's few and its own; the rest of the frame's (Lex's conversation, a
// decision opened over the page) are fetched once the frame is up.
//
// A word that is not there is never shown as its key. Nothing should ask for
// one (lib/i18n/page-words.test.ts holds the lists to the code), but if
// something does, it is left blank for the moment it takes to fetch the whole
// catalogue, and the page is drawn again with it.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import { IntlErrorCode, NextIntlClientProvider, useLocale, useMessages } from "next-intl";
import type { IntlError } from "next-intl";
import type { AppLocale } from "../../lib/i18n/locales";
import { joinWords } from "../../lib/i18n/page-words";
import type { Words } from "../../lib/i18n/page-words";

interface Later {
  /** The frame's later words are here. */
  ready: boolean;
  /** The last try did not reach the server. */
  failed: boolean;
  /** Fetches them, unless they are here or on their way. */
  want: () => void;
}

/** With no frame around it (a test, a page drawn alone) every word is there already. */
const LaterContext = createContext<Later>({ ready: true, failed: false, want: () => undefined });

export const useLaterWords = (): Later => useContext(LaterContext);

type Which = "later" | "all";

interface Got {
  of: Which;
  stamp: string;
  words: Words;
}

/** Around the whole app (app/layout.tsx): the frame's words, and what is fetched after. */
export function AppWords({
  locale,
  stamp,
  timeZone,
  words,
  children,
}: {
  locale: AppLocale;
  /** Changes when the same words would read differently: another language, another name for Lex. */
  stamp: string;
  timeZone: string;
  words: Words;
  children: ReactNode;
}) {
  const [got, setGot] = useState<Got | null>(null);
  const [failed, setFailed] = useState(false);
  const now = useRef({ stamp, got });
  now.current = { stamp, got };
  const asking = useRef<{ stamp: string; of: Which } | null>(null);
  /** The stamp the whole catalogue was asked for under: once each, whatever came of it. */
  const askedAll = useRef<string | null>(null);

  const read = useCallback(async (of: Which) => {
    const { stamp, got } = now.current;
    const covers = (had: { stamp: string; of: Which } | null) =>
      had !== null && had.stamp === stamp && (had.of === of || had.of === "all");
    if (covers(got) || covers(asking.current)) return;
    const mine = { stamp, of };
    asking.current = mine;
    setFailed(false);
    try {
      const res = await fetch(`/api/words?of=${of}`);
      if (!res.ok) throw new Error(String(res.status));
      const words = (await res.json()) as Words;
      // Asked again meanwhile, in another language: that answer is the one to keep.
      if (asking.current === mine) setGot({ of, stamp, words });
    } catch {
      if (asking.current === mine) setFailed(true);
    } finally {
      if (asking.current === mine) asking.current = null;
    }
  }, []);

  // Another language or another name: what was fetched is fetched again. The old
  // words stay until the new ones are here.
  useEffect(() => {
    const had = now.current.got;
    if (had && had.stamp !== stamp) void read(had.of);
  }, [stamp, read]);

  const onError = useCallback(
    (error: IntlError) => {
      console.error(error);
      if (typeof window === "undefined" || error.code !== IntlErrorCode.MISSING_MESSAGE) return;
      // Said while drawing: asked for after it.
      setTimeout(() => {
        if (askedAll.current === now.current.stamp) return;
        askedAll.current = now.current.stamp;
        void read("all");
      }, 0);
    },
    [read],
  );

  const messages = useMemo(() => (got ? joinWords(got.words, words) : words), [got, words]);
  const ready = got !== null;
  // The same function for good: what waits on it must not ask again because asking failed.
  const want = useCallback(() => void read("later"), [read]);
  const later = useMemo<Later>(() => ({ ready, failed, want }), [ready, failed, want]);
  return (
    <LaterContext.Provider value={later}>
      <NextIntlClientProvider
        locale={locale}
        timeZone={timeZone}
        messages={messages}
        onError={onError}
        getMessageFallback={blank}
      >
        {children}
      </NextIntlClientProvider>
    </LaterContext.Provider>
  );
}

const blank = () => "";

/** Around one page: its own words beside the ones the frame carries. */
export function MoreWords({ words, children }: { words: Words; children: ReactNode }) {
  const above = useMessages() as Words;
  const locale = useLocale();
  const messages = useMemo(() => joinWords(above, words), [above, words]);
  return (
    <NextIntlClientProvider locale={locale} messages={messages}>
      {children}
    </NextIntlClientProvider>
  );
}
