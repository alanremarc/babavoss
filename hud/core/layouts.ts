// Which slot layouts fit into which slot of a page layout.
export type SlotLayout =
  "Outline" | "List" | "Stage" | "Document" | "Properties" | "Transcript" | "Strip" | "Transport" | "Custom"

export type SlotName = "side" | "work" | "inspector" | "dock"

export const pageLayouts = {
  Column: { work: ["Document", "List"] },
  Split: { side: ["Outline", "List"], work: ["Document", "List", "Stage"] },
  Studio: {
    side: ["Outline", "List"],
    work: ["Stage", "Document", "List"],
    inspector: ["Properties", "Transcript"],
    dock: ["Strip", "Transport"],
  },
} as const satisfies Record<string, Partial<Record<SlotName, readonly SlotLayout[]>>>

export type PageLayout = keyof typeof pageLayouts

/** Says what is wrong with the content of a slot. A slot holds one layout, or nothing while its data is read. */
export function misfit(page: PageLayout, slot: SlotName, found: readonly (string | undefined)[]): string | undefined {
  const slots: Partial<Record<SlotName, readonly SlotLayout[]>> = pageLayouts[page]
  const takes: readonly string[] = [...(slots[slot] ?? []), "Custom"]
  const list = [takes.slice(0, -1).join(", "), takes.at(-1)].filter(Boolean).join(" or ")
  for (const name of found) {
    if (!name) return `The ${slot} of ${page} takes a layout: ${list}.`
    if (!takes.includes(name)) return `${name} does not fit into the ${slot} of ${page}. It takes ${list}.`
  }
  if (found.length > 1) return `The ${slot} of ${page} takes one layout and got ${found.length}.`
  return undefined
}
