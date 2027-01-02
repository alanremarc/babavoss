// Measure the available slot and turn long content into complete, readable pages at its actual font size.
import { useLayoutEffect, useRef, useState } from "react"
import type { ReactNode } from "react"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { Button, Inline, Text } from "voss"

export function useBox() {
  const ref = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const el = ref.current!
    function measure() {
      const width = el.clientWidth,
        height = el.clientHeight
      // Hidden tabs keep their last layout and their live children.
      if (width && height) setBox((old) => (old.width === width && old.height === height ? old : { width, height }))
    }
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    measure()
    return () => observer.disconnect()
  }, [])
  return [ref, box] as const
}

export function Pager({
  name,
  page,
  count,
  choose,
}: {
  name: string
  page: number
  count: number
  choose: (n: number) => void
}) {
  if (count < 2) return null
  return (
    <Inline className="face-pager" wrap={false} gap="xs" role="navigation" aria-label={name}>
      <Button
        size="icon-sm"
        variant="ghost"
        icon={ChevronLeft}
        hint={"Previous page of " + name}
        disabled={!page}
        onClick={() => choose(page - 1)}
      />
      <Text as="span" size="small" tone="muted" aria-live="polite">
        {page + 1} / {count}
      </Text>
      <Button
        size="icon-sm"
        variant="ghost"
        icon={ChevronRight}
        hint={"Next page of " + name}
        disabled={page + 1 >= count}
        onClick={() => choose(page + 1)}
      />
    </Inline>
  )
}

export function Paged({ name, children, current }: { name: string; children: ReactNode; current?: number }) {
  const [ref, box] = useBox()
  const flow = useRef<HTMLDivElement>(null)
  const last = useRef<{ width: number; height: number; current?: number } | null>(null)
  const [picked, pick] = useState(0)
  const [count, setCount] = useState(1)
  const page = Math.min(picked, count - 1)
  // Let the browser break complex scripts, wrapped code and rows between columns. Reserve the controls only on overflow.
  useLayoutEffect(() => {
    const el = flow.current!
    const width = el.clientWidth,
      height = ref.current!.clientHeight
    if (!width || !height) return
    function pages() {
      return Math.max(1, Math.ceil((el.scrollWidth - 1) / width))
    }
    el.style.height = height + "px"
    if (pages() > 1) el.style.height = Math.max(1, height - 30) + "px"
    const total = pages()
    setCount(total)
    if (
      current !== undefined &&
      (last.current?.current !== current || last.current.width !== width || last.current.height !== height)
    ) {
      const step = el.querySelector('[aria-current="step"]')
      if (step) {
        const bounds = el.getBoundingClientRect()
        const column = (step.getBoundingClientRect().left - bounds.left) / bounds.width
        pick(Math.max(0, Math.min(total - 1, Math.round(column))))
      }
    }
    last.current = { width, height, current }
  }, [box, children, current])
  return (
    <div ref={ref} className="face-pages">
      <div className="face-window">
        <div className="face-flow" ref={flow} style={{ transform: "translateX(" + -page * 100 + "%)" }}>
          {children}
        </div>
      </div>
      <Pager name={name} count={count} page={page} choose={pick} />
    </div>
  )
}
