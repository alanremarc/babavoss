// A picture or a sound that a tool delivers, in a place that has its size before the content arrives.
import { useState } from "react"
import { useBias } from "./bias.ts"
import { cn } from "./cn.ts"
import { Text } from "./layout.tsx"
import type { Read } from "./screen.tsx"
import { Zoom } from "./zoom.tsx"

/** Shows a picture or a sound. Its place keeps its height while it loads and when it is missing, so nothing below moves. */
export function Preview({
  kind = "picture",
  label,
  url,
  read,
  ratio = 3 / 2,
  zoom = false,
  onStep,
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
  /** Lets the person look into a picture on a `Stage`: the wheel, a drag, a double click, and buttons below it. */
  zoom?: boolean
  /** With `zoom`, goes to the next picture of several, or with -1 to the one before. */
  onStep?: (by: 1 | -1) => void
  className?: string
}) {
  const [broken, setBroken] = useState("")
  /** The form of the picture itself, so that its own corners are round and not those of the place. */
  const [form, setForm] = useState(0)
  const [shown, setShown] = useState("")
  // On a stage the place is given, and the picture is as large as fits.
  const staged = useBias().layout === "Stage" && kind === "picture"
  const words = read?.error ?? (url ? broken === url && "It could not be shown" : read?.waiting && "Loading…")
  // It stays while the next picture is read, so its keys and its buttons do too.
  if (staged && zoom && (url || read || onStep))
    return (
      <Zoom
        url={url}
        words={words || undefined}
        waiting={!url && !!read?.busy && !read.error}
        label={label}
        onStep={onStep}
        onError={() => setBroken(url!)}
      />
    )
  return (
    <div
      className={cn(
        "relative grid w-full place-items-center overflow-hidden rounded-2xl",
        staged ? "min-h-0 flex-1" : kind === "sound" ? "h-14" : "max-h-[60dvh]",
        !url && "bg-muted",
        className
      )}
      style={staged || kind === "sound" ? undefined : { aspectRatio: ratio }}
    >
      {words ? (
        <Text tone="muted">{words}</Text>
      ) : !url ? null : kind === "sound" ? (
        <audio aria-label={label} controls src={url} className="w-full" onError={() => setBroken(url)} />
      ) : (
        <img
          alt={label}
          src={url}
          className={cn(
            "max-h-full max-w-full rounded-2xl object-contain",
            !staged && "absolute inset-0 m-auto",
            shown === url && "checkered"
          )}
          style={staged || !form ? undefined : { aspectRatio: form, [form > ratio ? "width" : "height"]: "100%" }}
          onLoad={(e) => {
            setForm(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight || 0)
            setShown(url)
          }}
          onError={() => setBroken(url)}
        />
      )}
    </div>
  )
}
