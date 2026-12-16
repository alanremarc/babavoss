// One file, at `/open/PATH` (or `PATH:N`, at a line): the open tabs above it, one quiet line of what is known of it (its
// change, the pieces kept on it, who reaches it) with the reader's own tools, then its text or preview, the kept ranges
// marked in the gutter. Keys: Ctrl/Cmd+F find in file, Alt+Z wrap.
import { useEffect, useState } from "react"
import { CheckIcon, Code2Icon, CopyIcon, EyeIcon, SearchIcon, WrapTextIcon } from "lucide-react"
import { Button, Content, Header, cn, usePref } from "babavoss/ui"
import { modKey, useLive, useTab } from "babavoss/ui"
import { CodeViewer, type ViewMode } from "./code-viewer.tsx"
import { Stands } from "./marks.tsx"
import { escaped } from "./rows.ts"
import { FileTabBar, type TabView } from "./tab-bar.tsx"
import type { OpenView } from "./types.ts"

const TONE: Record<string, string> = { added: "text-success", modified: "text-warning", deleted: "text-destructive", renamed: "text-info" }

export function Reader({ path, line, tabs, onOpen, onPin, onClose }: { path: string; line: number; tabs: TabView[]; onOpen: (path: string) => void; onPin: (path: string) => void; onClose: (path: string) => void }) {
  const { navigate } = useTab()
  const { view } = useLive<OpenView>(escaped(`/open/${path}`))
  const [wrap, setWrap] = usePref<boolean>("explorer.wrap", false)
  const [find, setFind] = useState(false)
  const [copied, setCopied] = useState(false)
  const [modes, setModes] = useState<Record<string, ViewMode>>({})
  const file = view?.path === path ? view.file : undefined
  const fallback: ViewMode = file?.kind === "text" && file.previewable === "markdown" && !line ? "preview" : "code"
  const mode = (file && modes[file.path]) ?? fallback
  const setMode = (next: ViewMode) => file && setModes((was) => ({ ...was, [file.path]: next }))
  const kept = (view?.pieces ?? []).flatMap((piece) => {
    const at = (piece.now ?? piece.lines).split("-").map(Number)

    return at[0] ? [{ from: at[0], to: at[1] ?? at[0], why: piece.why, status: piece.status }] : []
  })

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "f" && file?.kind === "text") {
        event.preventDefault()
        if (file.previewable && mode === "preview") setMode("code")
        setFind(true)
      } else if (event.altKey && event.key.toLowerCase() === "z" && file?.kind === "text") {
        event.preventDefault()
        setWrap((was) => !was)
      }
    }

    window.addEventListener("keydown", onKey)

    return () => window.removeEventListener("keydown", onKey)
  })
  useEffect(() => setCopied(false), [path])

  const copy = () => {
    if (file?.kind !== "text") return
    void navigator.clipboard
      ?.writeText(file.content)
      .then(() => {
        setCopied(true)
        setTimeout(() => setCopied(false), 1500)
      })
      .catch(() => {})
  }
  const code = file?.kind === "text" && (!file.previewable || mode === "code")

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <FileTabBar tabs={tabs} activePath={path} onSelect={onOpen} onPin={onPin} onClose={onClose} />
      <div className="flex h-7 shrink-0 items-center gap-3 border-b border-border/60 px-3 text-meta text-muted-foreground">
        {view && typeof view.change !== "string" ? (
          <button type="button" className={cn("shrink-0 hover:underline", TONE[view.change.status])} onClick={() => navigate((view.change as { at: string }).at)}>
            {view.change.status} <span className="font-mono">+{view.change.plus} −{view.change.minus}</span>
          </button>
        ) : (
          <span className="shrink-0">unchanged</span>
        )}
        {view && view.pieces.length > 0 && (
          <span className="flex min-w-0 items-center gap-1.5 truncate">
            <span className="shrink-0">{view.pieces.length} kept</span>
            {view.pieces.slice(0, 4).map((piece) => (
              <button
                key={`${piece.n}/${piece.k}`}
                type="button"
                title={`#${piece.n} ${piece.question}\n${piece.why}`}
                onClick={() => navigate(escaped(`/open/${path}:${(piece.now ?? piece.lines).split("-")[0] || 1}`))}
                className="inline-flex shrink-0 items-center gap-1 rounded-sm px-1 font-mono hover:bg-foreground/[0.06]"
              >
                {piece.now ?? (piece.lines || "whole")}
                {piece.status !== "holds" && <Stands status={piece.status} />}
              </button>
            ))}
          </span>
        )}
        {view?.reach && view.reach.files > 0 && <span className="shrink-0 truncate">reached by {view.reach.files}</span>}
        <span className="flex-1" />
        {file?.kind === "text" && file.previewable && (
          <Header.Segments
            label="File lens"
            value={mode}
            set={setMode}
            options={[
              { id: "preview", label: "Preview", icon: <EyeIcon /> },
              { id: "code", label: "Code", icon: <Code2Icon /> },
            ]}
          />
        )}
        {code && (
          <>
            <Button variant={find ? "secondary" : "ghost"} size="icon-sm" tip={`Find in file (${modKey}F)`} aria-pressed={find} onClick={() => setFind((was) => !was)}>
              <SearchIcon />
            </Button>
            <Button variant={wrap ? "secondary" : "ghost"} size="icon-sm" tip="Wrap lines (Alt+Z)" aria-pressed={wrap} onClick={() => setWrap((was) => !was)}>
              <WrapTextIcon />
            </Button>
            <Button variant="ghost" size="icon-sm" tip={copied ? "Copied" : "Copy the file's text"} onClick={copy}>
              {copied ? <CheckIcon /> : <CopyIcon />}
            </Button>
          </>
        )}
      </div>
      {file ? (
        <CodeViewer file={file} relPath={path} viewMode={mode} onViewMode={setMode} wrap={wrap} onToggleWrap={() => setWrap((was) => !was)} findOpen={find} onFindOpen={setFind} kept={kept} focus={line} />
      ) : (
        <Content.Empty>{view === undefined ? "" : `No file at ${path}.`}</Content.Empty>
      )}
    </div>
  )
}
