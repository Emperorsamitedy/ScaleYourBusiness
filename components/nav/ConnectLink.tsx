// The way from a "connect this" reminder to its card on Connections. That
// screen picks its tab from the browser's address once, as it opens, and a
// link followed inside the app draws it before the address has changed: it
// would open on the first tab, without the card. So this one loads the page.

import type { AnchorHTMLAttributes } from "react";

export function ConnectLink(props: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  return <a {...props} />;
}
