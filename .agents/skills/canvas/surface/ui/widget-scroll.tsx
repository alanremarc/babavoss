// Canvas-level widget scroll container: owns focus-gated scrolling for every widget on the wall, hides native
// browser scrollbars completely (zero layout shift), shows a bottom fadeout indicator when unfocused, and draws
// a stylized interactive scrollbar thumb directly on the widget's right border edge when focused and scrollable.
import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type WheelEvent as ReactWheelEvent,
} from "react"
import { ChevronDownIcon } from "lucide-react"
import { cn } from "babavoss/kit/index.ts"

type ScrollMetrics = {
  y: boolean
  x: boolean
  moreBelow: boolean
  scrollTop: number
  scrollHeight: number
  clientHeight: number
}

const EMPTY_METRICS: ScrollMetrics = {
  y: false,
  x: false,
  moreBelow: false,
  scrollTop: 0,
  scrollHeight: 0,
  clientHeight: 0,
}

const TRACK_TOP_INSET = 14
const TRACK_BOTTOM_INSET = 20

export function WidgetScrollSurface({
  focused,
  zoom = 1,
  fadeBg = "var(--paper-bg)",
  fillHeight = false,
  edge = "border",
  className,
  innerClassName,
  children,
}: {
  focused: boolean
  zoom?: number
  fadeBg?: string
  /** Set true for fixed-height embedded frames (e.g. Html iframe) that fill 100% rather than growing vertically. */
  fillHeight?: boolean
  /** "border" draws the scrollbar centered on the widget's right border edge; "inset" keeps it inside clipped modals. */
  edge?: "border" | "inset"
  className?: string
  innerClassName?: string
  children: ReactNode
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const [metrics, setMetrics] = useState<ScrollMetrics>(EMPTY_METRICS)
  const [draggingThumb, setDraggingThumb] = useState(false)
  const thumbDragRef = useRef<{
    pointerId: number
    startY: number
    startScrollTop: number
    trackTravel: number
    maxScroll: number
  } | null>(null)

  const measure = useCallback(() => {
    const el = scrollRef.current

    if (!el) return
    const clientHeight = el.clientHeight
    const scrollHeight = el.scrollHeight
    const scrollTop = el.scrollTop
    const y = scrollHeight > clientHeight + 2
    const x = el.scrollWidth > el.clientWidth + 2
    const moreBelow = y && scrollTop + clientHeight < scrollHeight - 2

    setMetrics((cur) =>
      cur.y === y &&
      cur.x === x &&
      cur.moreBelow === moreBelow &&
      Math.abs(cur.scrollTop - scrollTop) < 0.5 &&
      cur.scrollHeight === scrollHeight &&
      cur.clientHeight === clientHeight
        ? cur
        : { y, x, moreBelow, scrollTop, scrollHeight, clientHeight },
    )
  }, [])

  useLayoutEffect(() => {
    measure()
    const el = scrollRef.current
    const inner = contentRef.current

    if (!el || typeof ResizeObserver === "undefined") return
    const ro = new ResizeObserver(measure)

    ro.observe(el)
    if (inner) ro.observe(inner)

    const mo =
      inner && typeof MutationObserver !== "undefined"
        ? new MutationObserver(() => requestAnimationFrame(measure))
        : null

    if (mo && inner) mo.observe(inner, { childList: true, subtree: true, characterData: true, attributes: false })

    return () => {
      ro.disconnect()
      mo?.disconnect()
    }
  }, [measure, focused])

  const onWheel = (event: ReactWheelEvent<HTMLDivElement>) => {
    if (!focused || event.ctrlKey || event.metaKey) return
    if (metrics.y || metrics.x) event.stopPropagation()
  }

  const invScale = 1 / Math.min(1, Math.max(0.35, zoom))
  const trackTop = Math.round(TRACK_TOP_INSET)
  const trackBottom = Math.round(TRACK_BOTTOM_INSET)
  const trackHeight = Math.max(16, metrics.clientHeight - trackTop - trackBottom)
  const maxScroll = Math.max(1, metrics.scrollHeight - metrics.clientHeight)
  const thumbHeight = metrics.y
    ? Math.min(trackHeight, Math.max(Math.round(22 * invScale), Math.round(trackHeight * (metrics.clientHeight / Math.max(1, metrics.scrollHeight)))))
    : 0
  const trackTravel = Math.max(1, trackHeight - thumbHeight)
  const thumbTop = metrics.y ? Math.round((metrics.scrollTop / maxScroll) * trackTravel) : 0
  const hitWidth = Math.round(12 * invScale)
  const barWidth = draggingThumb ? Math.round(4.5 * invScale) : Math.round(3 * invScale)

  const onTrackPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !metrics.y) return
    const el = scrollRef.current

    if (!el) return
    event.stopPropagation()
    event.preventDefault()

    const trackRect = event.currentTarget.getBoundingClientRect()
    const clickRatio = Math.max(0, Math.min(1, (event.clientY - trackRect.top - (thumbHeight * zoom) / 2) / Math.max(1, trackTravel * zoom)))

    el.scrollTop = clickRatio * maxScroll
    measure()
  }

  const onThumbPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !metrics.y) return
    const el = scrollRef.current

    if (!el) return
    event.stopPropagation()
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    setDraggingThumb(true)
    thumbDragRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startScrollTop: el.scrollTop,
      trackTravel,
      maxScroll,
    }
  }

  const onThumbPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = thumbDragRef.current
    const el = scrollRef.current

    if (!drag || !el) return
    event.stopPropagation()
    const worldDeltaY = (event.clientY - drag.startY) / Math.max(0.1, zoom)
    const nextTop = drag.startScrollTop + (worldDeltaY / drag.trackTravel) * drag.maxScroll

    el.scrollTop = Math.max(0, Math.min(drag.maxScroll, nextTop))
    measure()
  }

  const endThumbDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!thumbDragRef.current) return
    event.stopPropagation()
    thumbDragRef.current = null
    setDraggingThumb(false)
  }

  const showFade = !focused && metrics.moreBelow
  const showScrollbar = focused && metrics.y

  return (
    <div className="relative flex min-h-0 flex-1 flex-col rounded-[inherit]">
      {/* Clipped scroll viewport — native scrollbars hidden so content layout never shifts */}
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-[inherit]">
        <div
          ref={scrollRef}
          onScroll={measure}
          onWheel={onWheel}
          className={cn(
            "canvas-scroll-viewport flex min-h-0 flex-1 flex-col rounded-[inherit]",
            focused ? "overflow-x-auto overflow-y-auto" : "overflow-hidden",
            className,
          )}
        >
          <div
            ref={contentRef}
            className={cn(
              "flex min-w-0 flex-col",
              fillHeight ? "h-full flex-1" : "min-h-full shrink-0",
              innerClassName,
            )}
          >
            {children}
          </div>
        </div>

        {/* Bottom fadeout footer when unfocused & vertically overflowing */}
        {showFade && (
          <div
            aria-hidden
            style={{
              background: `linear-gradient(to bottom, transparent 0%, color-mix(in oklch, ${fadeBg} 76%, transparent) 58%, ${fadeBg} 100%)`,
            }}
            className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex h-10 items-end justify-center rounded-b-[inherit] pb-1"
          >
            <ChevronDownIcon className="size-3 text-muted-foreground/55 transition-colors group-hover:text-muted-foreground/85" />
          </div>
        )}
      </div>

      {/* Stylized Canvas-level overlay scrollbar drawn directly on the widget's right border edge (zero layout impact) */}
      {showScrollbar && (
        <div
          role="scrollbar"
          aria-orientation="vertical"
          aria-valuemin={0}
          aria-valuemax={Math.round(maxScroll)}
          aria-valuenow={Math.round(metrics.scrollTop)}
          onPointerDown={onTrackPointerDown}
          style={{
            top: trackTop,
            bottom: trackBottom,
            right: edge === "border" ? -Math.round(hitWidth / 2) : 0,
            width: hitWidth,
          }}
          className="group/sb pointer-events-auto absolute z-20 cursor-pointer"
        >
          {/* Faint edge guide line appearing only when hovering/dragging the edge scrollbar */}
          <div
            aria-hidden
            style={{ width: Math.max(1, Math.round(1.5 * invScale)) }}
            className={cn(
              "pointer-events-none absolute inset-y-0 left-1/2 -translate-x-1/2 rounded-full transition-opacity",
              draggingThumb ? "bg-foreground/14 opacity-100" : "bg-foreground/10 opacity-0 group-hover/sb:opacity-100",
            )}
          />
          {/* Draggable right-border-edge thumb */}
          <div
            onPointerDown={onThumbPointerDown}
            onPointerMove={onThumbPointerMove}
            onPointerUp={endThumbDrag}
            onPointerCancel={endThumbDrag}
            style={{
              top: thumbTop,
              height: thumbHeight,
              width: barWidth,
            }}
            className={cn(
              "canvas-scrollbar-thumb absolute left-1/2 -translate-x-1/2 rounded-full transition-[width,background-color] duration-120",
              draggingThumb && "canvas-scrollbar-thumb-active",
            )}
          />
        </div>
      )}
    </div>
  )
}
