// The home the person picked in the palette of this tab, whose own list then shows while none of its babas is in view

import { recall, remember } from "./session.ts"

const KEY = "studio.pickedHome"

export const pickedHome = (): string | null => recall(KEY) || null

/** Null once the person goes up from it, or shows a baba. */
export const pickHome = (slug: string | null): void => remember(KEY, slug ?? "")
