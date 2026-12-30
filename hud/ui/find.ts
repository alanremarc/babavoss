// How a find and the things it leaves know of each other: they stand in one part of the screen.
const part = (of: Element | null) => of?.closest("[data-layout], aside, main, [role=dialog]")

/** Shows what a find leaves from its start. */
export function toStart(field: Element | null) {
  const pane = part(field)?.querySelector(".pane")
  if (pane) pane.scrollTop = 0
}
/** Whether somebody looks for something beside it. */
export const finding = (list: Element | null) =>
  !!part(list)?.querySelector<HTMLInputElement>("input[type=search]")?.value
