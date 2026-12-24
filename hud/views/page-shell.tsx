// The frame of a full page such as audit or settings: a way back, the other pages, and the palette

import type { ReactNode } from "react"
import { ArrowLeftIcon, SearchIcon } from "lucide-react"
import { previousSessionId } from "../core/recents.ts"
import type { HudRoute } from "../core/routes.ts"
import { Button } from "../ui/button.tsx"
import { cn } from "../ui/cn.ts"
import { useHud } from "./context.ts"
import { RouteLink } from "./marks.tsx"

const PAGES = [
  { kind: "audit", label: "Audit" },
  { kind: "settings", label: "Settings" },
] as const

export function PageShell({ page, children }: { readonly page: (typeof PAGES)[number]["kind"]; readonly children: ReactNode }) {
  const { data, openPalette, recent, shortcut } = useHud()
  const sessions = data.sessions ?? []
  const lastId = previousSessionId(recent, undefined, new Set(sessions.map((session) => session.sessionId)))
  const last = sessions.find((session) => session.sessionId === lastId)
  const back: HudRoute = last ? { kind: "session", name: last.name } : { kind: "home" }

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-10 shrink-0 items-center gap-1 border-b border-border px-3">
        <Button asChild variant="ghost" size="sm">
          <RouteLink to={back}>
            <ArrowLeftIcon /> {last ? last.name : "Home"}
          </RouteLink>
        </Button>
        <nav className="mx-auto flex gap-1">
          {PAGES.map(({ kind, label }) => (
            <Button key={kind} asChild variant="ghost" size="sm" className={cn(kind === page ? "bg-muted" : "text-muted-foreground")}>
              <RouteLink to={{ kind }} aria-current={kind === page ? "page" : undefined}>
                {label}
              </RouteLink>
            </Button>
          ))}
        </nav>
        <Button variant="ghost" size="sm" onClick={openPalette}>
          <SearchIcon /> <span className="text-muted-foreground">{shortcut}</span>
        </Button>
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 px-4 py-6">{children}</div>
      </main>
    </div>
  )
}
