// The line from 0 to 100 of a report being written. The words beside it say
// the same figure, so the line is for the eye only.

export function RunBar({ percent }: { percent: number }) {
  return (
    <span className="run-bar" aria-hidden="true">
      <i style={{ width: `${Math.min(100, Math.max(0, percent))}%` }} />
    </span>
  );
}
