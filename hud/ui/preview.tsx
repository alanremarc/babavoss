// A picture or a sound that a tool delivers, in a place that has its size before the content arrives.
import { useState } from "react"
import { cn } from "./cn.ts"
import { Text } from "./layout.tsx"
import type { Read } from "./screen.tsx"

/** Shows a picture or a sound. Its place keeps its height while it loads and when it is missing, so nothing below moves. */
export function Preview({
  kind = "picture",
  label,
  url,
  read,
  ratio = 3 / 2,
  className,
}: {
  kind?: "picture" | "sound"
  /** What it shows, for a person who does not see it. */
  label: string
  /** A `data:` address from a tool, or an imported file. A baba reaches no other site. */
  url?: string
  /** The read that delivers `url`. It gives the words for waiting and for a failure. */
  read?: Omit<Read, "data">
  /** The width of the place divided by its height. A picture of another form fits inside. */
  ratio?: number
  className?: string
}) {
  const [broken, setBroken] = useState("")
  const words = read?.error ?? (url ? broken === url && "It could not be shown" : read?.waiting && "Loading…")
  return (
    <div
      className={cn(
        "relative grid w-full place-items-center overflow-hidden rounded-2xl",
        kind === "sound" ? "h-14" : "max-h-[60dvh]",
        !url && "bg-muted",
        className
      )}
      style={kind === "sound" ? undefined : { aspectRatio: ratio }}
    >
      {words ? (
        <Text tone="muted">{words}</Text>
      ) : !url ? null : kind === "sound" ? (
        <audio aria-label={label} controls src={url} className="w-full" onError={() => setBroken(url)} />
      ) : (
        <img
          alt={label}
          src={url}
          className="absolute inset-0 size-full rounded-2xl object-contain"
          onError={() => setBroken(url)}
        />
      )}
    </div>
  )
}
