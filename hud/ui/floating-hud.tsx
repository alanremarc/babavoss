// The current view’s floating avatar keeps navigation reachable without reserving any of the baba's viewport.
import { useRef, useState } from "react"
import { LocateFixed } from "lucide-react"
import { ActionMenu, type MenuAction } from "./controls.tsx"
import { Button } from "./button.tsx"
import { Mark } from "./mark.tsx"

const storageKey = "voss.hud.position"
const initial = { x: 0.5, y: 1 }
type Position = typeof initial
const fraction = (n: unknown): n is number => typeof n === "number" && n >= 0 && n <= 1

function restore(): Position {
  try {
    const point: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "null")
    if (point && typeof point === "object" && "x" in point && "y" in point && fraction(point.x) && fraction(point.y))
      return { x: point.x, y: point.y }
  } catch {
    // Storage can be disabled or contain an obsolete preference.
  }
  return initial
}

// Fractions describe the available travel of the whole button, including its touch target.
function move(button: HTMLElement, from: Position, dx: number, dy: number) {
  const box = button.parentElement!
  const clamp = (n: number) => Math.min(1, Math.max(0, n))
  return {
    x: clamp(from.x + dx / Math.max(1, box.clientWidth - button.offsetWidth)),
    y: clamp(from.y + dy / Math.max(1, box.clientHeight - button.offsetHeight)),
  }
}

interface Props {
  babaId: string
  identity: string
  shortcut: string
  attention: boolean
  expanded: boolean
  browse: () => void
  actions: () => MenuAction[]
}

export function FloatingHUD({ babaId, identity, shortcut, attention, expanded, browse, actions }: Props) {
  const [position, setPosition] = useState(restore)
  const [holding, setHolding] = useState(false)
  const drag = useRef<{ id: number; x: number; y: number; from: Position } | null>(null)
  const moved = useRef(false)
  const label = "Switch view · " + identity + (attention ? " · Needs attention" : "")
  function save(next: Position) {
    setPosition(next)
    try {
      localStorage.setItem(storageKey, JSON.stringify(next))
    } catch {
      // The position still works for the lifetime of this tab.
    }
  }
  return (
    <div className="pointer-events-none fixed inset-2 bottom-[max(12px,env(safe-area-inset-bottom))] z-30">
      {/* Keep the isolated document from taking the pointer mid-drag. */}
      {holding && <div className="pointer-events-auto fixed inset-0 cursor-grabbing" />}
      <ActionMenu actions={() => [
        ...actions(),
        { label: "Reset position", icon: LocateFixed, divider: true, run: () => save(initial) },
      ]}>
        <Button
          id="switch"
          variant="ghost"
          className="pointer-events-auto absolute size-11 touch-none rounded-full border-0 p-0 hover:bg-transparent active:cursor-grabbing aria-expanded:opacity-0 dark:hover:bg-transparent"
          style={{
            left: position.x * 100 + "%",
            top: position.y * 100 + "%",
            transform: `translate(${-position.x * 100}%, ${-position.y * 100}%)`,
          }}
          hint={label}
          shortcut={shortcut}
          aria-label={label}
          aria-keyshortcuts="Control+k Meta+k"
          aria-description="Drag or use arrow keys to move. Shift+F10 for view actions."
          aria-expanded={expanded}
          aria-haspopup="dialog"
          onKeyDown={(e) => {
            if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
            const dx = Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft")
            const dy = Number(e.key === "ArrowDown") - Number(e.key === "ArrowUp")
            if (!dx && !dy) return
            e.preventDefault()
            save(move(e.currentTarget, position, dx * 24, dy * 24))
          }}
          onPointerDown={(e) => {
            if (!e.isPrimary || e.button !== 0) return
            setHolding(true)
            moved.current = false
            drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, from: position }
            e.currentTarget.setPointerCapture(e.pointerId)
          }}
          onPointerMove={(e) => {
            const start = drag.current
            if (start?.id !== e.pointerId) return
            const dx = e.clientX - start.x
            const dy = e.clientY - start.y
            if (!moved.current && Math.hypot(dx, dy) < 5) return
            moved.current = true
            setPosition(move(e.currentTarget, start.from, dx, dy))
          }}
          onPointerUp={(e) => {
            const start = drag.current
            if (start?.id !== e.pointerId) return
            setHolding(false)
            drag.current = null
            if (moved.current) save(move(e.currentTarget, start.from, e.clientX - start.x, e.clientY - start.y))
          }}
          onLostPointerCapture={(e) => {
            if (drag.current?.id !== e.pointerId) return
            setPosition(drag.current.from)
            setHolding(false)
            drag.current = null
          }}
          onClick={(e) => {
            if (!e.detail || !moved.current) browse()
          }}
        >
          <span className="relative rounded-full bg-background shadow-[0_2px_10px_#0003,0_0_0_2px_var(--background)] motion-safe:transition-transform motion-safe:duration-150 group-hover/button:scale-110 group-active/button:scale-95">
            <Mark id={babaId} className="size-8" />
            {attention && <span className="absolute top-0 right-0 size-2 rounded-full bg-amber-500 ring-2 ring-background" />}
          </span>
        </Button>
      </ActionMenu>
    </div>
  )
}
