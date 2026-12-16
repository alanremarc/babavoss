// Home: the page where no tab is shown. A calm waiting page: the surfaces stand on the rail, so it says only where to
// look, what is wrong where no surface is found, and the session's footer.
import { useEffect, useState, type ReactNode } from "react"
import { agentNameOf } from "../../../../core/session.ts"
import { cn } from "../../../../ui/kit/cn.ts"
import { Tooltip, TooltipContent, TooltipTrigger } from "../../../../ui/kit/components/tooltip.tsx"
import type { HomeProps } from "./home.ts"

export function Desktop({ title, notice, foot }: HomeProps) {
  return (
    <section aria-label="Home" className="flex min-h-0 flex-1 flex-col items-center overflow-auto px-4 py-4 text-body">
      <h1 className="sr-only">{title}</h1>
      <p className="my-auto max-w-sm text-center text-meta text-muted-foreground">{notice ?? "Pick a surface on the rail, or ask the agent to open one."}</p>
      <div className="pt-2">{foot}</div>
    </section>
  )
}

const about = (key: string): string | undefined =>
  typeof document === "undefined" ? undefined : document.querySelector<HTMLMetaElement>(`meta[name="babavoss:${key}"]`)?.content || undefined

export const factsOf = () => {
  const session = about("session")

  return {
    root: about("root"),
    version: about("version"),
    session,
    agent: about("agent") ?? (session ? agentNameOf(session) : undefined),
    update: about("update"),
  }
}

/** Muted session footer: root/version, Northern agent name (click to copy session id), and update notice if any. */
export function Foot({ className, facts: given }: { className?: string; facts?: ReturnType<typeof factsOf> }): ReactNode {
  const [facts] = useState(() => given ?? factsOf())
  const [copied, setCopied] = useState(false)
  const { root, version, session, agent, update } = facts

  useEffect(() => {
    if (!copied) return

    const timer = setTimeout(() => setCopied(false), 1500)

    return () => clearTimeout(timer)
  }, [copied])

  if (!root && !session && !agent) return null

  const identity = agent ?? (session ? `session ${session.slice(0, 8)}` : undefined)

  return (
    <footer className={cn("flex w-full flex-wrap justify-center gap-x-3 px-2 text-meta text-muted-foreground", className)}>
      {root && <span className="truncate">{version ? `${root} ${version}` : root}</span>}
      {identity &&
        (session ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label={`Copy session id for ${identity}`}
                className="cursor-pointer rounded-sm font-medium whitespace-nowrap text-foreground/75 transition-colors hover:text-foreground focus-visible:text-foreground focus-visible:outline-none"
                onClick={() => void navigator.clipboard?.writeText(session).then(() => setCopied(true))}
              >
                {copied ? "Copied" : identity}
              </button>
            </TooltipTrigger>
            <TooltipContent side="top">session {session.slice(0, 8)} · click to copy</TooltipContent>
          </Tooltip>
        ) : (
          <span className="font-medium whitespace-nowrap text-foreground/75">{identity}</span>
        ))}
      {update && (
        <span className="truncate" title={`babavoss ${update} is out; ask the agent to update`}>
          babavoss {update} is out
        </span>
      )}
    </footer>
  )
}
