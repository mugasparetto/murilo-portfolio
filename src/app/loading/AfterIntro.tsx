"use client";

import { startTransition, useEffect, useState, type ReactNode } from "react";

import { intro, subscribeIntro } from "./intro";

/**
 * Mounts its children once the page's intro is over, and at once when there is
 * none: for what the page doesn't open on. See `afterLoad` in ./intro, which is
 * where their files are asked for a little earlier.
 *
 * As a transition, so React builds them a few milliseconds a frame instead of
 * all in one, behind a page that is moving by then.
 *
 * `now` for what turns out to be what the page opens on.
 */
export default function AfterIntro({
  now = false,
  children,
}: {
  now?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(() => now || intro.phase === "done");

  useEffect(() => {
    if (open) return;
    const look = () => {
      if (intro.phase === "done") startTransition(() => setOpen(true));
    };
    look();
    return subscribeIntro(look);
  }, [open]);

  return open ? children : null;
}
