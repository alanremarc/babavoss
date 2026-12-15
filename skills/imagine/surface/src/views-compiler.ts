// On-demand Bun.build compiler for project custom React views (`canvases/views/*.tsx` & `.local/canvases/views/*.tsx`).
// Rewrites imports of React and babavoss/kit to read from Imagine's already-loaded single runtime bridge so custom views
// never duplicate React instances and can be hot-loaded in the browser via Blob ESM dynamic import.
import type { BunPlugin } from "bun"
import type { CustomViewFile } from "./files.ts"

export type CompiledCustomView = {
  code?: string
  error?: string
  mtimeMs: number
}

const REACT_EXPORTS = [
  "Children",
  "Component",
  "Fragment",
  "PureComponent",
  "StrictMode",
  "Suspense",
  "cache",
  "cloneElement",
  "createContext",
  "createElement",
  "forwardRef",
  "isValidElement",
  "lazy",
  "memo",
  "startTransition",
  "use",
  "useActionState",
  "useCallback",
  "useContext",
  "useDebugValue",
  "useDeferredValue",
  "useEffect",
  "useId",
  "useImperativeHandle",
  "useInsertionEffect",
  "useLayoutEffect",
  "useMemo",
  "useOptimistic",
  "useReducer",
  "useRef",
  "useState",
  "useSyncExternalStore",
  "useTransition",
] as const

const KIT_EXPORTS = [
  "Alert",
  "AlertAction",
  "AlertDescription",
  "AlertTitle",
  "Badge",
  "Button",
  "Checkbox",
  "Content",
  "Dialog",
  "DialogContent",
  "DialogDescription",
  "DialogFooter",
  "DialogHeader",
  "DialogTitle",
  "DropdownMenu",
  "DropdownMenuContent",
  "DropdownMenuItem",
  "DropdownMenuLabel",
  "DropdownMenuSeparator",
  "DropdownMenuTrigger",
  "Empty",
  "EmptyContent",
  "EmptyDescription",
  "EmptyHeader",
  "EmptyMedia",
  "EmptyTitle",
  "Frame",
  "Header",
  "Input",
  "Popover",
  "PopoverContent",
  "PopoverTrigger",
  "Select",
  "SelectContent",
  "SelectItem",
  "SelectTrigger",
  "SelectValue",
  "Sidebar",
  "Slider",
  "Switch",
  "Textarea",
  "Toggle",
  "ToggleGroup",
  "ToggleGroupItem",
  "Toolbar",
  "Tooltip",
  "TooltipContent",
  "TooltipProvider",
  "TooltipTrigger",
  "cn",
  "useInspector",
  "usePref",
] as const

const reactBridgeCode = () =>
  `const m = globalThis.__BABA_CANVAS_DEPS__.react;\nexport default m;\nexport const { ${REACT_EXPORTS.join(", ")} } = m;\n`

const jsxBridgeCode = () =>
  "const m = globalThis.__BABA_CANVAS_DEPS__.jsxRuntime;\nexport const jsx = m.jsx;\nexport const jsxs = m.jsxs;\n" +
  "export const jsxDEV = m.jsx;\nexport const Fragment = m.Fragment;\n"

const kitBridgeCode = () =>
  `const m = globalThis.__BABA_CANVAS_DEPS__.kit;\nexport const { ${KIT_EXPORTS.join(", ")} } = m;\n`

const canvasBridgePlugin: BunPlugin = {
  name: "canvas-custom-view-bridge",
  setup(build) {
    build.onResolve({ filter: /^(?:react|react\/jsx-runtime|react\/jsx-dev-runtime|babavoss\/kit)$/ }, (args) => ({
      path: args.path,
      namespace: "canvas-bridge",
    }))

    build.onLoad({ filter: /.*/, namespace: "canvas-bridge" }, (args) => {
      if (args.path === "react") return { contents: reactBridgeCode(), loader: "js" }
      if (args.path === "react/jsx-runtime" || args.path === "react/jsx-dev-runtime") return { contents: jsxBridgeCode(), loader: "js" }
      if (args.path === "babavoss/kit") return { contents: kitBridgeCode(), loader: "js" }

      return { contents: "export default {};", loader: "js" }
    })
  },
}

const cache = new Map<string, CompiledCustomView>()

/** Compiles a single custom `.tsx` view into a self-contained browser ESM module, cached by `fullPath + mtimeMs`. */
export async function compileCustomView(view: CustomViewFile): Promise<CompiledCustomView> {
  const key = `${view.fullPath}:${view.mtimeMs}`
  const hit = cache.get(key)

  if (hit) return hit

  // Prune older cached versions of the same file.
  for (const existing of cache.keys()) {
    if (existing.startsWith(`${view.fullPath}:`)) cache.delete(existing)
  }

  try {
    const result = await Bun.build({
      entrypoints: [view.fullPath],
      format: "esm",
      target: "browser",
      jsx: { runtime: "automatic", development: false },
      minify: false,
      plugins: [canvasBridgePlugin],
    })

    if (!result.success || result.outputs.length === 0) {
      const error =
        result.logs
          .map((log) => (log.position ? `${log.position.file}:${log.position.line}:${log.position.column} ${log.message}` : log.message))
          .join("\n") || `Failed to build ${view.file}`
      const entry: CompiledCustomView = { error, mtimeMs: view.mtimeMs }

      cache.set(key, entry)

      return entry
    }

    const code = await result.outputs[0]!.text()
    const entry: CompiledCustomView = { code, mtimeMs: view.mtimeMs }

    cache.set(key, entry)

    return entry
  } catch (error) {
    const entry: CompiledCustomView = {
      error: error instanceof Error ? error.message : String(error),
      mtimeMs: view.mtimeMs,
    }

    cache.set(key, entry)

    return entry
  }
}
