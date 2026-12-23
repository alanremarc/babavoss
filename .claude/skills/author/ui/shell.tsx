// The shell of the home on the screen: whether its preview runs, the controls to build and stop it, and the preview itself

import { useState } from "react"
import { Button, Content, Sidebar } from "babavoss/ui"
import type { PageFacts, Run } from "./facts.ts"

type Preview = PageFacts["preview"]

function builtAt(preview: Preview): string {
  return preview.builtAt ? `built ${new Date(preview.builtAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""
}

/** Build and stop, with the reason of a refusal beside them. A build takes a moment, so the button says it runs. */
function ShellControls({ preview, offered, run }: { preview: Preview; offered: ReadonlySet<string>; run: Run }) {
  const [busy, setBusy] = useState<string | null>(null)
  const [reason, setReason] = useState<string | null>(null)
  const send = async (action: string) => {
    setBusy(action)
    setReason(await run(action))
    setBusy(null)
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-1">
        {offered.has("build") && (
          <Button size="xs" variant={preview.running ? "secondary" : "default"} disabled={busy !== null} onClick={() => void send("build")}>
            {busy === "build" ? "Building…" : preview.running ? "Build again" : "Build and run"}
          </Button>
        )}
        {offered.has("stop") && (
          <Button size="xs" variant="ghost" disabled={busy !== null} onClick={() => void send("stop")}>
            Stop
          </Button>
        )}
        {preview.running && preview.url && (
          <Button asChild size="xs" variant="ghost">
            <a href={preview.url} target="_blank" rel="noreferrer noopener">
              Open in a tab
            </a>
          </Button>
        )}
      </div>
      {(reason ?? preview.failed) && <p className="text-meta break-words text-destructive">{reason ?? preview.failed}</p>}
    </>
  )
}

export function ShellSection({ preview, offered, run }: { preview: Preview; offered: ReadonlySet<string>; run: Run }) {
  return (
    <Sidebar.Section title="Shell">
      <p className="flex min-h-5 items-center gap-2 text-body text-foreground">
        <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${preview.running ? "bg-success" : "bg-muted-foreground/45"}`} />
        <span className="min-w-0 flex-1 truncate">{preview.running ? (preview.url ?? "").replace(/^https?:\/\/|\/$/g, "") : "Does not run"}</span>
        <span className="shrink-0 font-mono text-meta text-muted-foreground tabular-nums">{builtAt(preview)}</span>
      </p>
      <ShellControls preview={preview} offered={offered} run={run} />
    </Sidebar.Section>
  )
}

/** The running preview, whole. A new build has a new address, so the frame loads it by itself. */
export function ShellStage({ preview, offered, run }: { preview: Preview; offered: ReadonlySet<string>; run: Run }) {
  if (!preview.running || !preview.url) {
    return (
      <Content.Empty title="The shell of this home does not run">
        <div className="flex flex-col items-center gap-2">
          <span>Build it to see this worktree's Baba Studio here, beside the live one.</span>
          <ShellControls preview={preview} offered={offered} run={run} />
        </div>
      </Content.Empty>
    )
  }

  return <iframe key={`${preview.url}${preview.builtAt ?? ""}`} title="The shell of this home" src={preview.url} className="min-h-0 w-full flex-1 border-0 bg-background" />
}
