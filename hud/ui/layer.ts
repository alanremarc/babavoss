// Where menus, dialogs and hints are drawn: the body, or the layer of a root that keeps its styles to itself.
let layer: HTMLElement | undefined
export const overlay = () => layer
export function drawIn(element: HTMLElement) {
  layer = element
}
