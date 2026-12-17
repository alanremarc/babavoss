// Calm waiting Home page matching main's host/shell/ui/pages/home.tsx (Desktop + muted Foot + saved checkpoint chips)

import { useEffect, useState } from "react"
import { Button, Tooltip, TooltipContent, TooltipTrigger } from "babavoss/ui"
import { useShell } from "./context.tsx"

export function HomePage() {
  const { bootstrap, skills, pages, openSkillPage } = useShell()
  const [copied, setCopied] = useState(false)
  const closedSaved = pages.filter((p) => p.runtime === "closed" && p.hasSave)

  useEffect(() => {
    if (!copied) {
      return
    }
    const timer = setTimeout(() => setCopied(false), 1500)

    return () => clearTimeout(timer)
  }, [copied])

  return (
    <section aria-label="Home" className="flex min-h-0 flex-1 flex-col items-center overflow-auto px-4 py-4 text-body">
      <h1 className="sr-only">babavoss</h1>
      <div className="my-auto flex max-w-sm flex-col items-center gap-3 text-center">
        <p className="text-meta text-muted-foreground">
          {skills.length === 0
            ? "No babas discovered yet in this workspace."
            : "Pick a baba on the rail, or ask the agent to open one."}
        </p>
        {closedSaved.length > 0 && (
          <div className="flex flex-wrap justify-center gap-1.5">
            {closedSaved.slice(0, 6).map((p) => (
              <Button
                key={p.pageId}
                size="xs"
                variant="outline"
                onClick={() => void openSkillPage(p.skill, { pageId: p.pageId })}
              >
                <span>{p.skill}</span>
                <span className="font-mono text-badge text-muted-foreground">{p.pageId}</span>
              </Button>
            ))}
          </div>
        )}
      </div>
      <footer className="flex w-full flex-wrap justify-center gap-x-3 px-2 pt-2 text-meta text-muted-foreground">
        <span className="truncate">babavoss {bootstrap.version}</span>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              className="cursor-pointer rounded-sm font-medium whitespace-nowrap text-foreground/75 transition-colors hover:text-foreground focus-visible:text-foreground focus-visible:outline-none"
              onClick={() => void navigator.clipboard?.writeText(bootstrap.projectDir).then(() => setCopied(true))}
            >
              {copied ? "Copied" : bootstrap.projectName}
            </button>
          </TooltipTrigger>
          <TooltipContent side="top">{bootstrap.projectDir} · click to copy</TooltipContent>
        </Tooltip>
        <span className="font-mono tabular-nums">:{bootstrap.port}</span>
      </footer>
    </section>
  )
}
