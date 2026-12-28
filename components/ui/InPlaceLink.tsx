"use client";

// A link to a page that also opens here (TASKS-TEDI 128). A plain click does
// what `onOpen` does, in place; the middle button, Ctrl, Cmd or Shift with a
// click, and the right click's menu open the page itself in a new tab, because
// it is a real link. `data-in-place` tells the loading bar that a plain click
// goes nowhere (components/nav/RouteProgress.tsx).

import Link from "next/link";
import type { ComponentProps } from "react";
import { isPlainClick } from "../../lib/nav/new-tab";

export function InPlaceLink({
  href,
  onOpen,
  ...rest
}: Omit<ComponentProps<typeof Link>, "href" | "onClick" | "prefetch"> & {
  href: string;
  /** What a plain click does here. */
  onOpen: () => void;
}) {
  return (
    <Link
      {...rest}
      href={href}
      // Most of these are opened in place: their pages are not fetched ahead.
      prefetch={false}
      data-in-place=""
      onClick={(e) => {
        if (!isPlainClick(e)) return;
        e.preventDefault();
        onOpen();
      }}
    />
  );
}
