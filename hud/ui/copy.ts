// Puts text on the clipboard from inside the sandbox.

/** Copies a text on a click or a key. Returns whether the browser allowed it. */
export function copy(text: string): boolean {
  // The sandbox has no clipboard of its own, but it may answer the old command.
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
