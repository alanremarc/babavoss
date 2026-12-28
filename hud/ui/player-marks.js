// The same two-tone marks and small line icons across the launcher and strip.
import { createElement } from "lucide"
import { avatarShape, AVATAR_RADIUS, AVATAR_OUTLINE } from "../core/avatar.ts"

export function icon(shape) {
  return createElement(shape, { "aria-hidden": "true", width: "15", height: "15", "stroke-width": "1.75" })
}

export function mark(id) {
  const { hue, isDeep, path, cut } = avatarShape(id)
  const r = AVATAR_RADIUS
  const svg = createElement(
    [
      ["circle", { r, fill: "var(--disc)" }],
      ["path", { d: path, fill: "var(--shape)", stroke: "var(--shape)", "stroke-width": AVATAR_OUTLINE }],
      ...(cut ? [["path", { d: cut, fill: "var(--disc)" }]] : []),
    ],
    {
      "aria-hidden": "true",
      width: 18,
      height: 18,
      stroke: "none",
      class: "mark",
      viewBox: [-r, -r, 2 * r, 2 * r].join(" "),
    }
  )
  svg.style.setProperty("--hue", hue)
  svg.classList.toggle("deep", isDeep)
  return svg
}
