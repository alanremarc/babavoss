// Puts text on the clipboard and tells at once whether that worked.

/** Copies a text on a click or a key. Returns whether the browser allowed it. */
export function copy(text: string): boolean {
  // The newer clipboard answers later and is missing on a plain http address.
  const write = (e: ClipboardEvent) => {
    e.clipboardData?.setData("text/plain", text)
    e.preventDefault()
    e.stopImmediatePropagation()
  }
  document.addEventListener("copy", write, { capture: true, once: true })
  const done = document.execCommand("copy")
  document.removeEventListener("copy", write, { capture: true })
  return done
}
