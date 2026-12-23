// The screen of an author baba: the round beside the design it is about

import "./styles.css"
import { useCallback, useEffect, useRef, useState } from "react"
import { Frame, Header, mountScreen, useBaba } from "babavoss/ui"
import { DesignSheet } from "./design.tsx"
import type { PageFacts, Run } from "./facts.ts"
import { RoundPanel } from "./round.tsx"
import { ShellStage } from "./shell.tsx"

type Mode = "design" | "changes" | "shell"

const ROUTE = "/page"
const FOLLOW_MS = 3000

/**
 * Reads the page again while it is in sight. The design is a file that anybody may write, and the voss shows a baba
 * again only after an action.
 */
function useFollow(refresh: () => Promise<void>): void {
  const latest = useRef(refresh)

  latest.current = refresh
  useEffect(() => {
    const look = () => void latest.current().catch(() => {})
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") {
        look()
      }
    }, FOLLOW_MS)

    window.addEventListener("focus", look)
    document.addEventListener("visibilitychange", look)

    return () => {
      clearInterval(timer)
      window.removeEventListener("focus", look)
      document.removeEventListener("visibilitychange", look)
    }
  }, [])
}

function Page() {
  const { view, offered, act, refresh } = useBaba(ROUTE)
  const [mode, setMode] = useState<Mode>("design")
  const [picked, setPicked] = useState<number | null>(null)

  useFollow(refresh)
  const run: Run = useCallback(
    async (action, payload) => {
      const { result } = await act(action, payload)

      return result.ok ? null : result.reason
    },
    [act],
  )

  if (!view) {
    return null
  }
  const facts = view.facts as unknown as PageFacts
  const differing = facts.sections.filter((s) => s.standing === "changed" || s.standing === "new").length + facts.removed.length
  const show = (key: string) => {
    setMode("design")
    requestAnimationFrame(() => document.getElementById(`section-${key}`)?.scrollIntoView({ block: "start", behavior: "smooth" }))
  }

  return (
    <Frame.Split
      id="author"
      sidebarTitle="Round"
      sidebar={<RoundPanel facts={facts} offered={offered} run={run} picked={picked} onPick={setPicked} onShow={show} />}
      headerNav={
        <Header.Title meta={`${facts.branch} against ${facts.base}`} note={facts.problem ?? facts.design}>
          {view.title}
        </Header.Title>
      }
      headerTools={
        <Header.Segments
          label="What to show"
          options={[
            { id: "design", label: "Design" },
            { id: "changes", label: `Changes · ${differing}` },
            { id: "shell", label: "Shell" },
          ]}
          value={mode}
          set={setMode}
        />
      }
    >
      {mode === "shell" ? (
        <ShellStage preview={facts.preview} offered={offered} run={run} />
      ) : (
        <DesignSheet facts={facts} mode={mode} offered={offered} run={run} onPick={setPicked} />
      )}
    </Frame.Split>
  )
}

if (typeof window !== "undefined") {
  mountScreen(Page)
}
