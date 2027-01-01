// The page in place of every other one until the person has let this browser in.
import { useEffect, useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import { ArrowRight, LoaderCircle } from "lucide-react"
import { message } from "../core/failures.ts"
import { letIn, request } from "../adapters/player.ts"
import { followAppearance } from "../ui/appearance.ts"
import { followScrollbars } from "../ui/scrollbars.ts"
import { Button } from "../ui/button.tsx"
import { Hints } from "../ui/controls.tsx"
import { Input } from "../ui/input.tsx"
import { VossMark } from "../ui/mark.tsx"

function Access() {
  const [mode, setMode] = useState<"desktop" | "token" | "connecting">("desktop")
  const [number, setNumber] = useState(""),
    [failure, setFailure] = useState("")
  const primary = useRef<HTMLButtonElement>(null)
  const controller = useRef<AbortController | null>(null)
  useEffect(() => {
    const abort = () => controller.current?.abort()
    window.addEventListener("pagehide", abort)
    return () => {
      window.removeEventListener("pagehide", abort)
      abort()
    }
  }, [])
  async function connect(token?: string) {
    if (controller.current) return
    const next = (controller.current = new AbortController())
    const digits = String(crypto.getRandomValues(new Uint32Array(1))[0]! % 1000000).padStart(6, "0")
    if (token) setMode("connecting")
    else setNumber(digits)
    setFailure("")
    try {
      if (token) await request("/_/login", {}, { Authorization: "Bearer " + token }, next.signal)
      else await request("/_/access", {}, { "X-Voss-Request": digits }, next.signal)
      // The address stays, so the page behind it opens.
      location.reload()
    } catch (e) {
      if (!next.signal.aborted) setFailure(message(e))
    } finally {
      controller.current = null
      if (token) setMode("token")
      else {
        setNumber("")
        requestAnimationFrame(() => primary.current?.focus())
      }
    }
  }
  function back() {
    setMode("desktop")
    setFailure("")
    requestAnimationFrame(() => primary.current?.focus())
  }
  return (
    <main
      className="grid min-h-dvh grid-rows-[1fr_auto_1fr] justify-items-center px-5 pt-4 pb-[max(1rem,calc(6dvh+3rem))] text-center text-base"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return
        if (number) controller.current?.abort()
        else if (mode === "token") back()
      }}
    >
      <div className="row-start-2 flex w-full max-w-66 min-w-0 flex-col items-center">
        <VossMark className="size-11" />
        <h1 className="mt-4 text-2xl font-semibold tracking-[-0.045em]">Baba Voss</h1>
        <p className="mt-1 text-muted-foreground [overflow-wrap:anywhere]">{location.host}</p>
        <div className="mt-8 flex min-h-11 w-full items-center justify-center">
          {number ? (
            <div role="status">
              <p className="text-sm text-muted-foreground">Match this number on your desktop</p>
              <strong className="block text-2xl/7 font-medium tracking-[0.16em] tabular-nums">{number}</strong>
            </div>
          ) : mode === "desktop" ? (
            <Button
              ref={primary}
              className="h-11 w-full max-w-52 gap-2 rounded-full text-[14px] tracking-tight hover:bg-primary/90"
              onClick={() => connect()}
            >
              Request access
              <ArrowRight className="size-4 transition-transform group-hover/button:translate-x-0.5" />
            </Button>
          ) : (
            <form
              className="relative w-full"
              onSubmit={(e) => {
                e.preventDefault()
                const token = String(new FormData(e.currentTarget).get("token") ?? "").trim()
                e.currentTarget.reset()
                if (token) void connect(token)
              }}
            >
              <Input
                name="token"
                aria-label="Access token"
                placeholder="Access token"
                type="password"
                autoComplete="off"
                autoFocus
                required
                readOnly={mode === "connecting"}
                className="h-11 rounded-full pr-12 pl-4 text-[16px] md:text-base"
              />
              <Button
                type="submit"
                aria-label="Connect with token"
                hint="Connect with token"
                disabled={mode === "connecting"}
                className="absolute top-1 right-1 size-9 rounded-full"
              >
                {mode === "connecting" ? <LoaderCircle className="animate-spin" /> : <ArrowRight className="size-4" />}
              </Button>
            </form>
          )}
        </div>
      </div>
      <div className="row-start-3 w-full max-w-72 min-w-0 self-start text-sm [overflow-wrap:anywhere]">
        {failure ? (
          <p role="alert" className="mt-3 text-destructive">
            {failure}
          </p>
        ) : mode !== "desktop" ? (
          <p className="mt-3 text-muted-foreground">
            Run <code>voss token</code> on this computer.
          </p>
        ) : null}
        <Button
          key={number || "method"}
          autoFocus={!!number}
          variant="ghost"
          className="mt-1 h-11 rounded-full px-4 font-normal text-muted-foreground hover:bg-transparent dark:hover:bg-transparent"
          disabled={mode === "connecting"}
          onClick={() => {
            if (number) controller.current?.abort()
            else if (mode === "token") back()
            else {
              setFailure("")
              setMode("token")
            }
          }}
        >
          {number ? "Cancel request" : mode === "desktop" ? "Use an access token" : "Back"}
        </Button>
      </div>
    </main>
  )
}

/**
 * A link on another site brings no cookie, also in a browser that was let in, such as an older link that leads here. What
 * this page asks for itself brings it, and so does its reload. After one the answer is known.
 */
async function open() {
  const [visit] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[]
  if (visit?.type !== "reload" && (await letIn())) return location.reload()
  createRoot(document.getElementById("root")!).render(
    <Hints>
      <Access />
    </Hints>
  )
}

followAppearance()
followScrollbars()
void open()
