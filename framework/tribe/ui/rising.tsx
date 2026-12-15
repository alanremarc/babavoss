// The faces that rise from a control: the shell reads the marks a shown tab's page carries (a same-origin frame, as Edit
// Mode's X-Ray reads its layouts), says which controls the person can see now, and draws each face over the tab's frame,
// from the control's place, clipped to the frame. A face takes no pointer and moves nothing under it. The rules are rise.ts.
import { useEffect, useRef } from "react"
import { ACT_MARK } from "../../kit/act.ts"
import { Face } from "./face.tsx"
import { anchorOf, LIFE, RISE_BY, SETTLE, SIZE, STILL, type Control } from "./rise.ts"
import { contentId } from "./rail.tsx"

/** A face rising now: who, from where in the page's viewport, inside which box (the frame). */
export type Rising = { id: number; name: string; x: number; y: number; frame: { x: number; y: number; width: number; height: number } }

/** The frame a tab's page is drawn in, while it is mounted. */
export const frameOf = (tab: string): HTMLIFrameElement | null => document.getElementById(contentId(tab))?.querySelector("iframe") ?? null

/**
 * Each marked control in the frame's page, in document order, with whether the person can see its leading square now. Only a
 * control whose mark is `wanted` is measured: a page may carry a thousand rows, and a call names one or two of them.
 */
export function controlsIn(frame: HTMLIFrameElement | null, wanted: (mark: string) => boolean): { controls: Control[]; elements: HTMLElement[] } {
  const doc = (() => {
    try {
      return frame?.contentDocument ?? null
    } catch {
      return null
    }
  })()

  if (!frame || !doc) return { controls: [], elements: [] }

  const elements = [...doc.querySelectorAll<HTMLElement>(`[${ACT_MARK}]`)]
  const controls = elements.map((el) => {
    const mark = el.getAttribute(ACT_MARK) ?? ""

    if (!wanted(mark)) return { mark, inView: false }

    const box = el.getBoundingClientRect()
    const at = anchorOf(box)
    const inside = box.width > 0 && box.height > 0 && at.x >= 0 && at.y >= 0 && at.x <= frame.clientWidth && at.y <= frame.clientHeight
    // Covered or scrolled out of its own box, the control is not what the person sees there.
    const hit = inside ? doc.elementFromPoint(at.x, at.y) : null

    return { mark, inView: !!hit && (hit === el || el.contains(hit)) }
  })

  return { controls, elements }
}

/**
 * Runs `then` once the frame's page has drawn what a call changed: a frame after its first change, or after `SETTLE` where it
 * changes nothing. A call often removes the very control that offered it (a chip that opens a file and goes), and a face
 * raised from where that control was would land on what the call put there.
 */
export function onceDrawn(frame: HTMLIFrameElement, then: () => void): void {
  const page = frame.contentWindow
  const body = (() => {
    try {
      return frame.contentDocument?.body ?? null
    } catch {
      return null
    }
  })()

  if (!page || !body) return then()

  let done = false
  const finish = () => {
    if (done) return
    done = true
    changed.disconnect()
    clearTimeout(late)
    then()
  }
  const changed = new MutationObserver(() => page.requestAnimationFrame(finish))
  const late = window.setTimeout(finish, SETTLE)

  changed.observe(body, { subtree: true, childList: true, attributes: true, characterData: true })
}

/** Where a face rises from, in the shell's viewport: the control's leading square, through the frame's place and scale. */
export function risingAt(frame: HTMLIFrameElement, el: HTMLElement, id: number, name: string): Rising {
  const outer = frame.getBoundingClientRect()
  const scale = frame.clientWidth ? outer.width / frame.clientWidth : 1
  const at = anchorOf(el.getBoundingClientRect())

  return {
    id,
    name,
    x: at.x * scale - SIZE / 2,
    y: at.y * scale - SIZE / 2,
    frame: { x: outer.x + frame.clientLeft * scale, y: outer.y + frame.clientTop * scale, width: frame.clientWidth * scale, height: frame.clientHeight * scale },
  }
}

/** The faces rising now, each over its frame; still where motion is reduced: it fades in place. */
export function Risings({ faces, still }: { faces: readonly Rising[]; still: boolean }) {
  return (
    <>
      {faces.map((face) => (
        <span
          key={face.id}
          aria-hidden
          data-slot="rising-frame"
          className="pointer-events-none fixed z-40 overflow-hidden"
          style={{ left: face.frame.x, top: face.frame.y, width: face.frame.width, height: face.frame.height }}
        >
          <RisingFace face={face} still={still} />
        </span>
      ))}
    </>
  )
}

function RisingFace({ face, still }: { face: Rising; still: boolean }) {
  const ref = useRef<HTMLSpanElement>(null)

  // The Web Animations API, not CSS: the kit stills every CSS animation where motion is reduced, and a face that came and
  // went at once would blink. Reduced, it only fades, in place.
  useEffect(() => {
    const rise = still ? 0 : -RISE_BY
    const animation = ref.current?.animate(
      [
        { opacity: 0.75, transform: "translateY(0)" },
        { opacity: 0.75, transform: "translateY(0)", offset: STILL / LIFE, easing: "ease-out" },
        { opacity: 0, transform: `translateY(${rise}px)` },
      ],
      { duration: LIFE, fill: "forwards" }
    )

    return () => animation?.cancel()
  }, [still])

  return (
    <span ref={ref} data-rising={face.name} className="absolute rounded-[30%]" style={{ left: face.x, top: face.y, opacity: 0.75 }}>
      <Face name={face.name} size={SIZE} />
    </span>
  )
}
