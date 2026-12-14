// The mark a control carries when a page ties it to the action it offers: `act` from babavoss/ui sets it with the
// control's handler, and each kit part that draws a control or a row lets it through to the element that takes the click.

/** The attribute that names the action a control offers, as `act` writes it and Tribe reads it. */
export const ACT_MARK = "data-baba-act"

/** What a kit part takes beside its handler so the mark reaches the element that takes the click. */
export type ActMark = { [ACT_MARK]?: string }
