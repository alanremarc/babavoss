// Short messages to the person, in the corner over everything else

export function Toasts({ toasts }: { readonly toasts: readonly { readonly id: number; readonly text: string }[] }) {
  if (toasts.length === 0) {
    return null
  }

  return (
    <div className="pointer-events-none fixed right-3.5 bottom-3 z-50 flex flex-col gap-1.5">
      {toasts.map((t) => (
        <div
          key={t.id}
          className="pointer-events-auto rounded-md border border-border bg-popover px-3 py-1.5 text-meta text-popover-foreground shadow-md"
        >
          {t.text}
        </div>
      ))}
    </div>
  )
}
