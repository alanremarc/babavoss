// Access and pin controls for the personal browser.
import { useEffect, useRef, useState } from "react"
import { LayoutGrid } from "lucide-react"
import type { View } from "../core/library.ts"
import { request, run } from "../adapters/player.ts"
import { Button } from "../ui/button.tsx"
import { Input } from "../ui/input.tsx"
import { Dialog, DialogTitle, DialogContent } from "../ui/dialog.tsx"
import { Mark } from "../ui/mark.tsx"

export function message(e: unknown) {
  return e instanceof Error ? e.message : String(e)
}
export function Access({ grant, error }: { grant: () => Promise<void>; error: string }) {
  const [number, setNumber] = useState(""),
    [failure, setFailure] = useState("")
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
    setNumber(token ? "" : digits)
    setFailure("")
    try {
      if (token) await request("/login", {}, { Authorization: "Bearer " + token }, next.signal)
      else await request("/access", {}, { "X-Voss-Request": digits }, next.signal)
      await grant()
    } catch (e) {
      if (!next.signal.aborted) setFailure(message(e))
    } finally {
      controller.current = null
      setNumber("")
    }
  }
  return (
    <main className="mx-auto mt-[16dvh] grid w-[min(360px,92vw)] gap-4 rounded-xl border bg-card p-6 text-base shadow-xs">
      <div className="flex items-center gap-2 font-semibold">
        <LayoutGrid size={16} /> Baba Voss
      </div>
      <div>
        <h1 className="text-lg font-semibold">Browser access</h1>
        <p className="text-sm text-muted-foreground">{location.host}</p>
      </div>
      {number ? (
        <>
          <div className="rounded-lg bg-muted p-3 text-center" role="status">
            Match this number on your desktop
            <strong className="block py-2 text-2xl tracking-widest tabular-nums">{number}</strong>Waiting for approval…
          </div>
          <Button variant="outline" onClick={() => controller.current?.abort()}>
            Cancel request
          </Button>
        </>
      ) : (
        <>
          <Button className="h-8" onClick={() => connect()}>
            Request access
          </Button>
          <details id="fallback" className="text-sm text-muted-foreground">
            <summary>Use an access token</summary>
            <form
              className="mt-3 grid gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                const token = String(new FormData(e.currentTarget).get("token") ?? "").trim()
                e.currentTarget.reset()
                if (token) void connect(token)
              }}
            >
              <span>
                For a host without a desktop, run <code>voss token</code> in the checkout.
              </span>
              <Input id="token" name="token" aria-label="Access token" type="password" autoComplete="off" required />
              <Button variant="outline">Connect with token</Button>
            </form>
          </details>
        </>
      )}
      {(failure || error) && (
        <p role="alert" className="text-destructive">
          {failure || error}
        </p>
      )}
    </main>
  )
}
export type PinTarget = { view: View; title: string; original?: View }
export function PinPanel({
  target,
  close,
  refresh,
}: {
  target: PinTarget
  close: () => void
  refresh: () => Promise<void>
}) {
  const { view, title, original } = target
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState(title)
  const [newPin, chooseNew] = useState(!original)
  async function save(op: "pin" | "unpin") {
    if (busy) return
    setBusy(true)
    try {
      await run(op, {
        url: view.url,
        title: op === "unpin" ? undefined : newPin ? name.trim() : original?.title,
        previous: newPin ? view.pin?.key : original?.url,
      })
      await refresh()
      close()
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !busy) close()
      }}
    >
      <DialogContent id="pin-dialog" aria-describedby={undefined} className="gap-3">
        <DialogTitle>{view.pin ? "Edit pin" : original && !newPin ? "Update pin" : "Pin view"}</DialogTitle>
        <div className="flex items-center gap-2 text-muted-foreground" title={view.url}>
          {view.app && (
            <>
              <Mark id={view.app.id} />
              <span className="shrink-0">{view.app.title}</span>
              <span>/</span>
            </>
          )}
          <span className="truncate">{title}</span>
        </div>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            void save("pin")
          }}
        >
          {original && !newPin ? (
            <p className="text-base [overflow-wrap:anywhere]">
              Replace the view pinned as <strong>{original.title}</strong> with the current view?
            </p>
          ) : (
            <Input
              aria-label="View name"
              id="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
              onFocus={(e) => e.target.select()}
              required
              maxLength={200}
            />
          )}
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-end gap-1">
            {view.pin && (
              <Button variant="ghost" type="button" disabled={busy} onClick={() => save("unpin")}>
                Unpin
              </Button>
            )}
            {original && !newPin && (
              <Button variant="outline" type="button" disabled={busy} onClick={() => chooseNew(true)}>
                Pin as new
              </Button>
            )}
            <span className="flex-1" />
            <Button variant="ghost" type="button" id="cancel" disabled={busy} onClick={close}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !name.trim()}>
              {view.pin ? "Rename" : newPin ? "Pin view" : "Update pin"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
