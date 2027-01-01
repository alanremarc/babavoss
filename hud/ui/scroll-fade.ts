// The room that a scrollbar takes, for the fade of what scrolls.

/** The mask of a part also covers its scrollbars, and CSS cannot ask how wide they are. A phone draws them over the content. */
export function measureScrollbar() {
  const probe = document.createElement("div")
  probe.style.cssText = "position: absolute; visibility: hidden; overflow: scroll; scrollbar-width: thin"
  document.body.append(probe)
  document.documentElement.style.setProperty("--scrollbar", probe.offsetWidth - probe.clientWidth + "px")
  probe.remove()
}
