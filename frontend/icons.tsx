// Workspace monogram derivation and fallback avatar component for Baba Studio

export function projectMonogram(name: string): string {
  const cleaned = name.trim()

  if (!cleaned) {
    return "P"
  }
  const tokens = cleaned
    .split(/[\s\-_/.()[\]]+/)
    .map((t) => t.replace(/[^A-Za-z0-9]/g, ""))
    .filter(Boolean)

  if (tokens.length >= 2) {
    return `${tokens[0]![0]!}${tokens[1]![0]!}`.toUpperCase()
  }

  const single = tokens[0] ?? cleaned
  const camelMatch = /^[a-z0-9]+([A-Z])/.exec(single)

  if (camelMatch) {
    return `${single[0]!}${camelMatch[1]!}`.toUpperCase()
  }

  return single.slice(0, 2).toUpperCase()
}

export function ProjectMonogram({ name, className }: { readonly name: string; readonly className?: string }) {
  return (
    <span
      aria-hidden
      className={
        className ??
        "inline-flex size-full items-center justify-center rounded-[4px] text-[11px] font-semibold tracking-tight leading-none uppercase select-none"
      }
    >
      {projectMonogram(name)}
    </span>
  )
}
