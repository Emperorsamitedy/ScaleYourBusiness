"use client";

// The field under a question's tiles for an answer none of them says
// (TASKS-TEDI 100). When a tile seems to say the same, it is offered under the
// words: the person takes it or keeps what they typed (TASKS-TEDI 152).

import type { OwnRead } from "../understand";
import { listedKey } from "../understand";
import { useIntakeWords } from "../words";

/** The option words were read as: taken only by its button, never by Next. */
export function OwnOffer({
  read,
  disabled = false,
  decidesNext = false,
  onTake,
  onKeep,
}: {
  read: OwnRead;
  disabled?: boolean;
  /** Whether what is asked next depends on the option: the reason it has to be one. */
  decidesNext?: boolean;
  /** `code`: the one pressed of several that are only near. */
  onTake: (code?: string) => void;
  /** Keep the words themselves; null where only an option can be the answer. */
  onKeep: (() => void) | null;
}) {
  const { tr } = useIntakeWords();
  if (read.closest) {
    return (
      <p className="ix-note ix-offer" role="status">
        <span>{tr(listedKey("closest", decidesNext))}</span>
        {read.closest.map((o) => (
          <button
            key={o.code}
            type="button"
            className="ix-link"
            disabled={disabled}
            onClick={() => onTake(o.code)}
          >
            {o.label}
          </button>
        ))}
      </p>
    );
  }
  return (
    <p className="ix-note ix-offer" role="status">
      <span>{tr(read.whole ? "own.offer" : "own.offerPart", { value: read.value })}</span>
      <button type="button" className="ix-link" disabled={disabled} onClick={() => onTake()}>
        {tr("own.take")}
      </button>
      {onKeep && (
        <button type="button" className="ix-link" disabled={disabled} onClick={onKeep}>
          {tr("own.keep")}
        </button>
      )}
    </p>
  );
}

export function OwnAnswer({
  value,
  onChange,
  onEnter,
  labelledBy,
  disabled,
  decidesNext,
  read,
  onTake,
  onKeepWords,
  boxRef,
}: {
  value: string;
  onChange: (text: string) => void;
  onEnter: () => void;
  labelledBy: string;
  disabled: boolean;
  decidesNext: boolean;
  /** What the words were read as and offers, until they change. */
  read: OwnRead | null;
  onTake: (code?: string) => void;
  /** Record the words themselves; null where only an option can be the answer. */
  onKeepWords: (() => void) | null;
  /** The box itself: pressing "Other" leads here. */
  boxRef?: React.Ref<HTMLInputElement>;
}) {
  const { tr } = useIntakeWords();
  return (
    <div className="ix-own">
      <input
        ref={boxRef}
        className="ix-input"
        type="text"
        autoComplete="off"
        aria-label={tr("own.placeholder")}
        aria-describedby={labelledBy}
        placeholder={tr("own.placeholder")}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          // Enter also picks a word in a Chinese keyboard: that one isn't for us.
          if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
          e.preventDefault();
          onEnter();
        }}
      />
      {read && (
        <OwnOffer
          read={read}
          disabled={disabled}
          decidesNext={decidesNext}
          onTake={onTake}
          onKeep={onKeepWords}
        />
      )}
    </div>
  );
}
