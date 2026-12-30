// The parts of a document as links, with the one that is in view.
import { cn } from "./cn.ts"

/** Links to the parts of a document. */
export function JumpList({
  id,
  title,
  items,
  current,
  onSelect,
}: {
  id: string
  title: string
  items: readonly { id: string; title: string; nested?: boolean }[]
  current?: string
  onSelect: (id: string) => void
}) {
  if (!items.length) return null
  return (
    <nav id={id} aria-label={title} className="mb-7">
      <h2 className="mb-2 pl-3 text-sm font-medium">{title}</h2>
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          aria-current={item.id === current ? "location" : undefined}
          className={cn(
            "block w-full border-l py-1.5 pr-2 pl-3 text-left text-sm text-muted-foreground [overflow-wrap:anywhere] outline-offset-[-2px] hover:text-foreground aria-[current=location]:border-selection aria-[current=location]:text-selection pointer-coarse:py-3",
            item.nested && "pl-6"
          )}
          onClick={() => onSelect(item.id)}
        >
          {item.title}
        </button>
      ))}
    </nav>
  )
}
