// Moving the strip of pictures by itself: one step at an even pace, further at
// once. A hand on the strip takes it over. It is moved here and not by the
// browser's own smooth scrolling, whose pace differs and whose half-done
// scrolls look like a swipe back.

/** As long as the app's longer movements (--d-record in app/sheet.css). */
const SLIDE_MS = 280;

/** How far along at a moment, both as shares: quick at first, then settling. */
export function eased(share: number): number {
  const s = Math.min(1, Math.max(0, share));
  return 1 - (1 - s) ** 4;
}

export interface Slider {
  /** To a place in pixels. */
  to: (left: number, smooth: boolean) => void;
  /** Whether it is moving by itself. */
  moving: () => boolean;
  /** Lets go of it where it is. */
  stop: () => void;
}

export function sliderOf(el: HTMLElement): Slider {
  let frame: number | null = null;
  const stop = () => {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    el.style.removeProperty("scroll-snap-type");
  };
  return {
    moving: () => frame !== null,
    stop,
    to: (left, smooth) => {
      stop();
      const from = el.scrollLeft;
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (!smooth || still || Math.abs(left - from) < 1) {
        el.scrollLeft = left;
        return;
      }
      // Snapping would pull each frame back to a whole picture.
      el.style.setProperty("scroll-snap-type", "none");
      let start: number | null = null;
      const step = (now: number) => {
        start ??= now;
        const share = (now - start) / SLIDE_MS;
        el.scrollLeft = from + (left - from) * eased(share);
        if (share < 1) {
          frame = requestAnimationFrame(step);
          return;
        }
        el.scrollLeft = left;
        stop();
      };
      frame = requestAnimationFrame(step);
    },
  };
}
