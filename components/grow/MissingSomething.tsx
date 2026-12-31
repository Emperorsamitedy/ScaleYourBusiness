"use client";

// "Missing something?" at the foot of Grow (TASKS-TEDI 137): say what ScaleX
// should do that it doesn't yet, and read the team's answer here, with a price
// when it costs extra. An owner says yes or no to the price; a yes is kept for
// the team and charges nothing (lib/requests/service.ts).

import { useEffect, useRef, useState } from "react";
import type { FeatureRequest } from "../../lib/requests/service";
import { dataOf } from "../home/home-model";
import { useRead } from "../home/useRead";
import { SheetCard } from "../sheet/PageHead";
import { Retry } from "../sheet/Retry";
import { moneyText } from "../sheet/num";
import { useTr } from "../sheet/useTr";

const MAX_WORDS = 1000;

type Notice = "sent" | "full" | "failed" | null;

/** One thing asked for: the words, then where it stands. */
function Asked({
  request: r,
  owner,
  busy,
  onDecide,
}: {
  request: FeatureRequest;
  owner: boolean;
  busy: boolean;
  onDecide: (id: string, accept: boolean) => void;
}) {
  const { tr, locale } = useTr("grow");
  const price =
    r.price &&
    tr(`missing.${r.price.every}`, {
      price: moneyText(r.price.amount_minor, r.price.currency, locale),
    });
  return (
    <li>
      <p className="gw-asked">{r.words}</p>
      {r.answer === null ? (
        <p className="gw-what">{tr("missing.looking")}</p>
      ) : (
        <p className="gw-answer">{r.answer}</p>
      )}
      {price && <p className="gw-price">{price}</p>}
      {price && r.accepted !== null && (
        <p className="gw-what" id={`gw-said-${r.id}`} tabIndex={-1}>
          {tr(r.accepted ? "missing.agreed" : "missing.declined")}
        </p>
      )}
      {price &&
        r.accepted === null &&
        (owner ? (
          <p className="gw-acts">
            <button
              type="button"
              className="gw-go"
              disabled={busy}
              onClick={() => onDecide(r.id, true)}
            >
              {tr("missing.yes")}
            </button>
            <button
              type="button"
              className="gw-second"
              disabled={busy}
              onClick={() => onDecide(r.id, false)}
            >
              {tr("missing.no")}
            </button>
          </p>
        ) : (
          <p className="gw-what">{tr("missing.ownerOnly")}</p>
        ))}
    </li>
  );
}

export function MissingSomething({ owner }: { owner: boolean }) {
  const { tr } = useTr("grow");
  const [read, reload] = useRead<{ requests: FeatureRequest[] }>("/api/requests");
  /** What the last press came back with, until a newer read lands. */
  const [now, setNow] = useState<FeatureRequest[] | null>(null);
  /** The request just decided on: its buttons are gone, so the keyboard goes to what they became. */
  const decided = useRef<string | null>(null);
  const [words, setWords] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const requests = now ?? dataOf(read)?.requests ?? [];

  useEffect(() => {
    if (read.state === "read" && !read.refreshing && !read.lapsed) setNow(null);
  }, [read]);
  useEffect(() => {
    if (decided.current === null) return;
    const said = document.getElementById(`gw-said-${decided.current}`);
    if (said === null) return;
    decided.current = null;
    said.focus();
  }, [requests]);

  const post = async (body: object): Promise<Notice> => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch("/api/requests", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const out = (await res.json()) as { outcome?: string; requests?: FeatureRequest[] };
      if (out.requests) {
        setNow(out.requests);
        reload();
      }
      return res.ok ? null : out.outcome === "full" ? "full" : "failed";
    } catch {
      return "failed";
    } finally {
      setBusy(false);
    }
  };
  const send = async () => {
    const failed = await post({ words });
    if (failed === null) setWords("");
    setNotice(failed ?? "sent");
  };
  const decide = async (id: string, accept: boolean) => {
    decided.current = id;
    const failed = await post({ id, accept });
    // Nothing to go to: a later read must not move the keyboard.
    if (failed !== null) decided.current = null;
    setNotice(failed);
  };

  return (
    <SheetCard id="gw-missing" title={tr("missing.title")} className="gw-missing">
      <p className="gw-what">{tr("missing.line")}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (words.trim() !== "" && !busy) void send();
        }}
      >
        <label htmlFor="gw-want">{tr("missing.label")}</label>
        <textarea
          id="gw-want"
          rows={3}
          maxLength={MAX_WORDS}
          value={words}
          onChange={(e) => setWords(e.target.value)}
        />
        <button type="submit" className="gw-go" disabled={busy || words.trim() === ""}>
          {tr("missing.send")}
        </button>
      </form>
      <p className="gw-notice" role="status">
        {notice && tr(`missing.${notice}`)}
      </p>
      {read.state === "failed" && now === null && (
        <>
          <p className="gw-notice">{tr("missing.unread")}</p>
          <Retry onRetry={reload} />
        </>
      )}
      {requests.length > 0 && (
        <ul className="gw-asks">
          {requests.map((r) => (
            <Asked
              key={r.id}
              request={r}
              owner={owner}
              busy={busy}
              onDecide={(id, accept) => void decide(id, accept)}
            />
          ))}
        </ul>
      )}
    </SheetCard>
  );
}
