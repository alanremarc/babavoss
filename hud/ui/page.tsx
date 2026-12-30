// A page of another server on this computer inside the baba, such as a preview, at the size of its device.
import { useEffect, useEffectEvent, useImperativeHandle, useLayoutEffect, useRef, useState } from "react"
import type { Ref } from "react"
import { cn } from "./cn.ts"
import { Text } from "./layout.tsx"

export interface PageHandle {
  /** Sends a message to the page. */
  send: (message: unknown) => void
  /** Whether the person can see it. A browser draws nothing of a page out of sight, so an app in it may not answer. */
  inView: () => boolean
}

/**
 * Shows a page from an address that the package declares in `origins`. It stays loaded while the parts around it change.
 * The page runs without an origin of its own, so its server has to allow any origin for its scripts and data.
 */
export function Page({
  url,
  title,
  size,
  reload = 0,
  onMessage,
  onLoad,
  className,
  ref,
}: {
  url: string
  title: string
  /** Draws it at this size, such as that of a phone, and makes it smaller where the place is. Without it the page fills the place. */
  size?: { width: number; height: number }
  /** Another number loads the page again. */
  reload?: number
  /** Hears what the page says to its parent. */
  onMessage?: (message: unknown) => void
  onLoad?: () => void
  className?: string
  ref?: Ref<PageHandle>
}) {
  const place = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const [scale, setScale] = useState<number>()
  const [loaded, setLoaded] = useState("")
  const [slow, setSlow] = useState(false)
  const key = url + "#" + reload
  useImperativeHandle(
    ref,
    () => ({
      send: (message) => frame.current?.contentWindow?.postMessage(message, "*"),
      inView: () => !document.hidden && !!frame.current?.checkVisibility(),
    }),
    []
  )
  const hear = useEffectEvent((e: MessageEvent) => {
    if (e.source === frame.current?.contentWindow) onMessage?.(e.data)
  })
  useEffect(() => {
    window.addEventListener("message", hear)
    return () => window.removeEventListener("message", hear)
  }, [])
  useLayoutEffect(() => {
    if (!size) return
    const box = place.current!
    function fit() {
      // Out of sight it keeps its size.
      if (!box.clientWidth || !box.clientHeight) return
      const scale = Math.min(1, box.clientWidth / size!.width, box.clientHeight / size!.height)
      // Whole pixels at both sides, because an edge between two of them shows as a line.
      const width = Math.floor(size!.width * scale)
      setScale((width - ((box.clientWidth - width) % 2)) / size!.width)
    }
    fit()
    const sizes = new ResizeObserver(fit)
    sizes.observe(box)
    return () => sizes.disconnect()
  }, [size?.width, size?.height])
  useEffect(() => {
    if (loaded === key) return
    const timer = setTimeout(() => setSlow(true), 1500)
    return () => {
      clearTimeout(timer)
      setSlow(false)
    }
  }, [loaded, key])
  const page = (
    <iframe
      key={key}
      ref={frame}
      src={url}
      title={title}
      // Without an origin of its own a document is named by the star alone.
      allow="autoplay *; fullscreen *"
      onLoad={() => {
        setLoaded(key)
        onLoad?.()
      }}
      // The empty document is white, so it shows once the page is there.
      className={cn("block size-full border-0", loaded !== key && "opacity-0")}
    />
  )
  return (
    <div
      ref={place}
      className={cn("relative grid min-h-0 min-w-0 flex-1 place-items-center overflow-hidden", className)}
    >
      {size ? (
        <div
          // A light page on a light sheet would have no end at its sides.
          className="overflow-hidden outline -outline-offset-1 outline-border"
          style={{
            width: Math.round(size.width * (scale ?? 0)),
            height: Math.floor(size.height * (scale ?? 0)),
            borderRadius: 24 * (scale ?? 0),
          }}
        >
          <div className="origin-top-left" style={{ width: size.width, height: size.height, scale }}>
            {page}
          </div>
        </div>
      ) : (
        page
      )}
      {slow && loaded !== key && (
        <Text tone="muted" className="absolute">
          The page does not answer yet
        </Text>
      )}
    </div>
  )
}
