"use client";

// ScaleX's own box beside a walk (task 115): the form the key goes in. Where
// there is one, a step that happens in it shows the box itself and no picture,
// and whoever holds the box (WithSteps) brings it up to the walk.

import { createContext } from "react";

/** Told when the walk comes to the box or leaves it; moved when the reader just pressed something. */
export type ToBox = (at: boolean, moved: boolean) => void;

/** Null where no box stands beside the walk. */
export const BoxBeside = createContext<ToBox | null>(null);
