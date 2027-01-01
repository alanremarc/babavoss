// How a find and the things it leaves know of each other: they stand in one part of the screen.

/** The part around an element. A search in a bar stands over the body it looks through, and can be outside its layout. */
export const partOf = (of: Element | null) =>
  of?.closest("[data-tools-body]") ?? of?.closest("[data-layout], aside, main, [role=dialog]")

/** Shows what a find leaves from its start. */
export function toStart(field: Element | null) {
  // A stage that stays loaded behind the list may have a pane too.
  const pane = [...(partOf(field)?.querySelectorAll(".pane") ?? [])].find((pane) => pane.checkVisibility())
  if (pane) pane.scrollTop = 0
}
/** Whether somebody looks for something beside it, or in the bar over it. */
export const finding = (list: Element | null) =>
  !!partOf(list)?.querySelector<HTMLInputElement>("input[type=search]")?.value
