// ScaleX as an app on the phone or the computer (TASKS-TEDI 136). The browser
// offers it once, soon after the page opens and long before anybody reaches
// Settings, so the offer is kept here from the first screen on (AppFrame
// loads this file). Keeping it also stops Chrome's own bar over the page.

interface InstallOffer extends Event {
  prompt: () => Promise<unknown>;
}

let offer: InstallOffer | null = null;
const listeners = new Set<() => void>();
const keep = (next: InstallOffer | null) => {
  offer = next;
  for (const tell of listeners) tell();
};

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    keep(e as InstallOffer);
  });
  window.addEventListener("appinstalled", () => keep(null));
}

export const installOffer = () => offer;
export function onInstallOffer(tell: () => void): () => void {
  listeners.add(tell);
  return () => listeners.delete(tell);
}

/** Shows the browser's own question. An offer works once. */
export async function install(): Promise<void> {
  const held = offer;
  keep(null);
  await held?.prompt();
}

export type InstallWay = "button" | "iphone" | "android" | null;

/** Pure: how this browser puts ScaleX on the home screen; null when it is there already, or can't. */
export function installWay(at: {
  userAgent: string;
  touchPoints: number;
  standalone: boolean;
  offered: boolean;
}): InstallWay {
  if (at.standalone) return null;
  if (at.offered) return "button";
  if (
    /iPhone|iPad|iPod/.test(at.userAgent) ||
    (at.userAgent.includes("Macintosh") && at.touchPoints > 1)
  ) {
    return "iphone";
  }
  return at.userAgent.includes("Android") ? "android" : null;
}
