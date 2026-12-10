// Declarative React ViewTree runtime: manages reactive board-level & widget-level state contexts, resolves
// `{ "$": path }` / `{ "$board": path }` props, evaluates `when` visibility conditions, dynamically mounts
// custom `.tsx` views, and isolates every widget inside a per-widget ErrorBoundary.
import { Component, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import type { PresetId } from "babavoss/kit/index.ts"
import { evaluateWhen, resolveProps, writePath, type ViewNode, type WidgetChrome } from "../src/tree.ts"
import { useCustomViewComponent } from "./custom-loader.ts"
import { STDLIB_COMPONENTS, type ViewContext } from "./stdlib.tsx"

type BoardStateCtx = {
  boardState: Record<string, unknown>
  setBoardState: (path: string, value: unknown) => void
  viewVersions: Record<string, number>
}

const BoardStateContext = createContext<BoardStateCtx>({
  boardState: {},
  setBoardState: () => {},
  viewVersions: {},
})

/** Provides shared reactive board-level state across all widgets on a board, syncing external JSON state updates. */
export function BoardStateProvider({
  initialState,
  viewVersions,
  children,
}: {
  initialState?: Record<string, unknown>
  viewVersions: Record<string, number>
  children?: ReactNode
}) {
  const [boardState, setBoardStateRaw] = useState<Record<string, unknown>>(() => initialState ?? {})
  const sig = useMemo(() => JSON.stringify(initialState ?? {}), [initialState])
  const prevSig = useRef(sig)

  useEffect(() => {
    if (sig !== prevSig.current) {
      prevSig.current = sig
      setBoardStateRaw(initialState ?? {})
    }
  }, [sig, initialState])

  const setBoardState = useCallback((path: string, value: unknown) => {
    const clean = path.startsWith("board.") ? path.slice(6) : path

    setBoardStateRaw((cur) => writePath(cur, clean, value))
  }, [])

  const value = useMemo<BoardStateCtx>(() => ({ boardState, setBoardState, viewVersions }), [boardState, setBoardState, viewVersions])

  return <BoardStateContext.Provider value={value}>{children}</BoardStateContext.Provider>
}

type WidgetStateCtx = {
  state: Record<string, unknown>
  setState: (path: string, value: unknown) => void
}

const WidgetStateContext = createContext<WidgetStateCtx>({
  state: {},
  setState: () => {},
})

/** Provides widget-local reactive state, routing `"board.*"` writes transparently to the parent BoardStateProvider. */
export function WidgetStateProvider({
  initialState,
  children,
}: {
  initialState?: Record<string, unknown>
  children?: ReactNode
}) {
  const { setBoardState } = useContext(BoardStateContext)
  const [state, setStateRaw] = useState<Record<string, unknown>>(() => initialState ?? {})
  const sig = useMemo(() => JSON.stringify(initialState ?? {}), [initialState])
  const prevSig = useRef(sig)

  useEffect(() => {
    if (sig !== prevSig.current) {
      prevSig.current = sig
      setStateRaw(initialState ?? {})
    }
  }, [sig, initialState])

  const setState = useCallback(
    (path: string, value: unknown) => {
      if (path.startsWith("board.")) {
        setBoardState(path.slice(6), value)

        return
      }
      const clean = path.startsWith("widget.") ? path.slice(7) : path

      setStateRaw((cur) => writePath(cur, clean, value))
    },
    [setBoardState],
  )

  const value = useMemo<WidgetStateCtx>(() => ({ state, setState }), [state, setState])

  return <WidgetStateContext.Provider value={value}>{children}</WidgetStateContext.Provider>
}

/** Isolates runtime render errors inside a single widget so a broken custom view never crashes the wall. */
export class WidgetErrorBoundary extends Component<
  { widgetId: string; resetKey: string; children: ReactNode },
  { error?: string }
> {
  override state: { error?: string } = {}

  static getDerivedStateFromError(error: unknown): { error: string } {
    return { error: error instanceof Error ? error.message : String(error) }
  }

  override componentDidUpdate(prevProps: { resetKey: string }) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: undefined })
    }
  }

  override render() {
    if (this.state.error) {
      return (
        <div className="flex h-full min-h-0 flex-1 flex-col justify-center gap-1 p-3.5 text-meta">
          <p className="font-semibold text-destructive">View error ({this.props.widgetId})</p>
          <p className="font-mono text-badge break-words text-muted-foreground">{this.state.error}</p>
        </div>
      )
    }

    return this.props.children
  }
}

function CustomViewMount({
  name,
  version,
  resolvedProps,
  ctx,
  children,
}: {
  name: string
  version: number
  resolvedProps: Record<string, unknown>
  ctx: ViewContext
  children?: ReactNode
}) {
  const { Component: Loaded, loading, error } = useCustomViewComponent(name, version)

  if (loading) {
    return <div className="flex flex-1 items-center justify-center p-4 text-badge text-muted-foreground">Loading {name}…</div>
  }
  if (error || !Loaded) {
    return (
      <div className="flex flex-1 flex-col justify-center gap-1 p-3.5 text-meta">
        <p className="font-semibold text-destructive">Custom view unavailable ({name})</p>
        <p className="font-mono text-badge break-words text-muted-foreground">{error ?? "Not found in canvases/views or .local/canvases/views"}</p>
      </div>
    )
  }

  return (
    <Loaded {...resolvedProps} ctx={ctx}>
      {children}
    </Loaded>
  )
}

export type ViewTreeHostProps = {
  widgetId: string
  chrome: WidgetChrome
  focused: boolean
  dragging: boolean
  openLink: (at: string) => void
  mode: "light" | "dark"
  scale: number
  reduced: boolean
  theme: PresetId | "dynamic"
  numbers: { hue: number; tint: number; vivid: number }
}

/** Recursively renders a declarative ViewNode tree with live state-to-props bindings and custom React view mounting. */
export function ViewTree({ node, host }: { node: ViewNode; host: ViewTreeHostProps }) {
  const { boardState, setBoardState, viewVersions } = useContext(BoardStateContext)
  const { state, setState } = useContext(WidgetStateContext)

  const ctx = useMemo<ViewContext>(
    () => ({
      widgetId: host.widgetId,
      chrome: host.chrome,
      focused: host.focused,
      dragging: host.dragging,
      state,
      boardState,
      setState,
      setBoardState,
      openLink: host.openLink,
      mode: host.mode,
      scale: host.scale,
      reduced: host.reduced,
      theme: host.theme,
      numbers: host.numbers,
    }),
    [host, state, boardState, setState, setBoardState],
  )

  const renderNode = (cur: ViewNode, key: string): ReactNode => {
    if (!evaluateWhen(cur.when, state, boardState)) return null

    const resolvedProps = resolveProps(cur.props, state, boardState)
    const renderedChildren = cur.children?.length ? cur.children.map((child, idx) => renderNode(child, `${key}.${idx}`)) : undefined

    if (cur.type.startsWith("custom/")) {
      const name = cur.type.slice("custom/".length)
      const version = viewVersions[cur.type] ?? 0

      return (
        <CustomViewMount key={key} name={name} version={version} resolvedProps={resolvedProps} ctx={ctx}>
          {renderedChildren}
        </CustomViewMount>
      )
    }

    const Builtin = STDLIB_COMPONENTS[cur.type]

    if (!Builtin) {
      return (
        <div key={key} className="rounded-sm border border-warning/40 bg-warning/[0.06] px-2.5 py-1.5 text-badge text-warning">
          Unknown view type <code className="font-mono">{cur.type}</code>
        </div>
      )
    }

    return (
      <Builtin key={key} {...resolvedProps} ctx={ctx}>
        {renderedChildren}
      </Builtin>
    )
  }

  return <>{renderNode(node, "root")}</>
}
