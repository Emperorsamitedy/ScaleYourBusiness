"use client";

// The words in the browser (lib/i18n/page-words.ts). Every page carries the
// frame's few and its own; the rest of the frame's (Lex's conversation, a
// decision opened over the page) are fetched once the frame is up.
//
// What comes late must leave the page that stands alone. next-intl makes
// every translator again when the words around it are another object, and a
// screen that reads its data with one among what it depends on then reads it
// again: on 2027-01-01 a pasted list and a half-written answer were lost that
// way. So the late words go around the parts that need them (LateWords) and
// never into the page's own.
//
// A word that is not there is never shown as its key. Nothing should ask for
// one (lib/i18n/page-words.test.ts holds the lists to the code), but if
// something does, it is left blank for the moment it takes to fetch the whole
// catalogue, which is then filled into the same objects.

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
import { missingWord } from "../../lib/i18n/missing";
import { copyWords, fillIn, joinWords } from "../../lib/i18n/page-words";
import type { Words } from "../../lib/i18n/page-words";

interface Later {
  /** The frame's later words are here. */
  ready: boolean;
  /** The last try did not reach the server. */
  failed: boolean;
  words: Words;
  /** Fetches them, unless they are here in this language or on their way. */
  want: () => void;
}

/** With no frame around it (a test, a page drawn alone) every word is there already. */
const LaterContext = createContext<Later>({
  ready: true,
  failed: false,
  words: {},
  want: () => undefined,
});

export const useLaterWords = (): Later => useContext(LaterContext);

/** Every set of words in use on the page, for the whole catalogue to be filled into. */
const InUse = createContext<Set<Words> | null>(null);

interface Got {
  stamp: string;
  words: Words;
}

/** What to do about a fetch of words, given what is here and what is on its way. */
export function fetchNeeded(
  stamp: string,
  got: { stamp: string } | null,
  asking: { stamp: string } | null,
): boolean {
  return got?.stamp !== stamp && asking?.stamp !== stamp;
}

/** How long to wait before asking again on its own; after the last, only a person asks. */
export const ASK_AGAIN_MS: readonly number[] = [2_000, 10_000, 30_000];
/** The whole catalogue is asked for this often at most, for one language. */
const ALL_TRIES = 3;

/** In this page's own language: another tab may have changed the reader's since. */
async function fetchWords(of: "later" | "all", locale: AppLocale): Promise<Words> {
  const res = await fetch(`/api/words?of=${of}&in=${locale}`);
  if (!res.ok) throw new Error(String(res.status));
  return (await res.json()) as Words;
}

/** The late words: fetched when wanted, and again for another language or another name. */
function useLate(stamp: string, locale: AppLocale): Later {
  const [got, setGot] = useState<Got | null>(null);
  const [failed, setFailed] = useState(false);
  const now = useRef({ stamp, got, locale });
  now.current = { stamp, got, locale };
  const asking = useRef<{ stamp: string } | null>(null);
  const tries = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const read = useCallback(async () => {
    const { stamp, got, locale } = now.current;
    if (!fetchNeeded(stamp, got, asking.current)) return;
    const mine = { stamp };
    asking.current = mine;
    if (timer.current) clearTimeout(timer.current);
    setFailed(false);
    try {
      const words = await fetchWords("later", locale);
      // Asked again meanwhile, in another language: that answer is the one to keep.
      if (asking.current !== mine) return;
      asking.current = null;
      tries.current = 0;
      setGot({ stamp, words });
    } catch {
      if (asking.current !== mine) return;
      asking.current = null;
      setFailed(true);
      const wait = ASK_AGAIN_MS[tries.current++];
      if (wait !== undefined) timer.current = setTimeout(() => void read(), wait);
    }
  }, []);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  // Here, but of the language or the name before: asked for again, whether the
  // change came after them or while they were on their way. The old ones stay
  // until the new ones are here.
  const stale = got !== null && got.stamp !== stamp;
  useEffect(() => {
    if (!stale) return;
    tries.current = 0;
    void read();
  }, [stale, stamp, got, read]);

  // One function for good: what waits on it must not ask again because asking failed.
  const want = useCallback(() => void read(), [read]);
  return useMemo(
    () => ({ ready: got !== null, failed, words: got?.words ?? {}, want }),
    [got, failed, want],
  );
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
  const later = useLate(stamp, locale);

  // ── a word nobody listed ──
  const [inUse] = useState(() => new Set<Words>());
  const spare = useRef<Got | null>(null);
  const current = useRef(stamp);
  current.current = stamp;
  const language = useRef(locale);
  language.current = locale;
  const all = useRef({ stamp: "", tries: 0, asking: false });
  // next-intl draws every reader of its context again when `now` changes, and keeps
  // their translators. Nothing in the app reads next-intl's `now`. A word missing
  // from a branch that is here comes back this way; where the whole branch was
  // missing, its translator stays as it was until the page is opened again
  // (page-words.test.ts keeps that from happening).
  const [drawn, setDrawn] = useState<Date | undefined>(undefined);

  const readAll = useCallback(async () => {
    const stamp = current.current;
    if (all.current.stamp !== stamp) all.current = { stamp, tries: 0, asking: false };
    const mine = all.current;
    if (mine.asking || mine.tries >= ALL_TRIES || spare.current?.stamp === stamp) return;
    mine.asking = true;
    mine.tries++;
    try {
      const words = await fetchWords("all", language.current);
      if (current.current !== stamp) return;
      spare.current = { stamp, words };
      for (const part of inUse) fillIn(part, words);
      setDrawn(new Date());
    } catch {
      // Not reached: the next word that is missing asks again, up to the limit.
    } finally {
      mine.asking = false;
    }
  }, [inUse]);

  const onError = useCallback(
    (error: IntlError) => {
      if (error.code !== IntlErrorCode.MISSING_MESSAGE) {
        console.error(error);
        return;
      }
      missingWord(error);
      // Said while drawing: asked for after it.
      if (typeof window !== "undefined") setTimeout(() => void readAll(), 0);
    },
    [readAll],
  );

  const messages = useMemo(() => {
    const own = copyWords(words);
    return spare.current?.stamp === stamp ? fillIn(own, spare.current.words) : own;
  }, [words, stamp]);
  useInUse(inUse, messages);

  return (
    <LaterContext.Provider value={later}>
      <InUse.Provider value={inUse}>
        <NextIntlClientProvider
          locale={locale}
          timeZone={timeZone}
          messages={messages}
          {...(drawn ? { now: drawn } : {})}
          onError={onError}
          getMessageFallback={blank}
        >
          {children}
        </NextIntlClientProvider>
      </InUse.Provider>
    </LaterContext.Provider>
  );
}

const blank = () => "";

function useInUse(all: Set<Words> | null, words: Words) {
  useEffect(() => {
    all?.add(words);
    return () => void all?.delete(words);
  }, [all, words]);
}

/** Around one page: its own words beside the ones the frame carries. */
export function MoreWords({ words, children }: { words: Words; children: ReactNode }) {
  const above = useMessages() as Words;
  const locale = useLocale();
  const messages = useMemo(() => joinWords(above, copyWords(words)), [above, words]);
  useInUse(useContext(InUse), messages);
  return (
    <NextIntlClientProvider locale={locale} messages={messages}>
      {children}
    </NextIntlClientProvider>
  );
}

/** Around a part of the frame that needs the late words, and nothing else. */
export function LateWords({ children }: { children: ReactNode }) {
  const { words } = useLaterWords();
  return <MoreWords words={words}>{children}</MoreWords>;
}
