// Closes menus and popovers when the person goes on in a page that runs inside the baba.

/** A press in such a page is not seen here. Only the focus tells of it. */
export function leavePanels() {
  window.addEventListener("blur", () => {
    // The browser moves the focus after the event.
    setTimeout(() => {
      const page = document.activeElement
      // An app in the page can take the focus by itself, without a press.
      if (!(page instanceof HTMLIFrameElement) || !page.matches(":hover")) return
      if (!document.querySelector("[data-radix-popper-content-wrapper]")) return
      // Radix waits for the click after a press of the first button, and none comes.
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse", button: 1 }))
    })
  })
}
