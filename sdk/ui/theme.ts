// Parametric OKLCH theming engine: derives all shadcn + Instrument pro-tool tokens from (hue, tint, vivid) with APCA-verified contrast.
// Run `bun sdk/ui/theme.ts` after changing STEPS to regenerate sdk/ui/theme.css (enforced by tests/sdk/theme.spec.ts).

export type Mode = "light" | "dark"
/** `hue` 0–360; `tint`, how strongly the greys lean to it, and `vivid`, how coloured the accent is, 0–100. */
export type Theme = { hue: number; tint: number; vivid: number }

/** The presets, the first the default. Adding one is adding its row. */
export const PRESETS = [
  { id: "neutral", label: "Neutral", theme: { hue: 0, tint: 0, vivid: 0 } },
  { id: "absolutely", label: "Absolutely", theme: { hue: 42, tint: 12, vivid: 52 } },
  { id: "ocean", label: "Ocean", theme: { hue: 235, tint: 22, vivid: 72 } },
] as const satisfies readonly { id: string; label: string; theme: Theme }[]

export type PresetId = (typeof PRESETS)[number]["id"]

export const isPreset = (id: unknown): id is PresetId => PRESETS.some((p) => p.id === id)
export const presetOf = (id: PresetId): Theme => PRESETS.find((p) => p.id === id)!.theme

export interface CuratedTheme {
  readonly id: string
  readonly label: string
  readonly storageTheme: PresetId | "dynamic"
  readonly theme: Theme
}

/** Curated studio palettes mapped onto the existing (theme, hue, tint, vivid) contract. */
export const CURATED_THEMES: readonly CuratedTheme[] = [
  { id: "neutral", label: "Neutral", storageTheme: "neutral", theme: { hue: 0, tint: 0, vivid: 0 } },
  { id: "slate", label: "Slate", storageTheme: "dynamic", theme: { hue: 230, tint: 32, vivid: 18 } },
  { id: "absolutely", label: "Absolutely", storageTheme: "absolutely", theme: { hue: 42, tint: 12, vivid: 52 } },
  { id: "sand", label: "Sand", storageTheme: "dynamic", theme: { hue: 72, tint: 26, vivid: 44 } },
  { id: "ocean", label: "Ocean", storageTheme: "ocean", theme: { hue: 235, tint: 22, vivid: 72 } },
  { id: "nord", label: "Nord", storageTheme: "dynamic", theme: { hue: 212, tint: 28, vivid: 46 } },
  { id: "forest", label: "Forest", storageTheme: "dynamic", theme: { hue: 155, tint: 24, vivid: 52 } },
  { id: "iris", label: "Iris", storageTheme: "dynamic", theme: { hue: 278, tint: 22, vivid: 60 } },
  { id: "rose", label: "Rose", storageTheme: "dynamic", theme: { hue: 8, tint: 20, vivid: 56 } },
] as const

export function matchCuratedTheme(
  storageTheme: string,
  hue: number,
  tint: number,
  vivid: number,
): CuratedTheme | undefined {
  if (storageTheme === "neutral" || storageTheme === "absolutely" || storageTheme === "ocean") {
    return CURATED_THEMES.find((c) => c.id === storageTheme)
  }
  if (storageTheme !== "dynamic") {
    return undefined
  }

  return CURATED_THEMES.find(
    (c) =>
      c.storageTheme === "dynamic" &&
      Math.round(c.theme.hue) === Math.round(hue) &&
      Math.round(c.theme.tint) === Math.round(tint) &&
      Math.round(c.theme.vivid) === Math.round(vivid),
  )
}

/** Max chroma of tinted greys (tint 100) and gamut-safe accent (vivid 100). */
export const TINT_CHROMA = 0.024
export const VIVID_CHROMA = 0.135
/** Vividness at which accent lightness finishes its ramp to `to`. */
export const VIVID_FULL = 60
/** Hue where a vivid colour is brightest for its OKLCH lightness (cyan); `dip` peaks here and is 0 opposite it. */
export const BRIGHT_HUE = 200

/**
 * A token colour derivation step:
 * - Parametric step: lightness `l` (ramps to `to` by `VIVID_FULL`, minus `dip` near `BRIGHT_HUE`), chroma `c * tint + v * vivid`,
 *   theme hue, optional `alpha` for container-relative fills and hairlines.
 * - Fixed step: fixed `l`, `chroma`, `hue` (and optional `alpha`) invariant across themes (semantic status, selection, stage, categories).
 */
export type Step =
  | { l: number; to?: number; dip?: number; c?: number; v?: number; alpha?: number }
  | { l: number; chroma: number; hue: number; alpha?: number }

export const TOKENS = [
  "well",
  "stage",
  "background",
  "foreground",
  "card",
  "card-foreground",
  "popover",
  "popover-foreground",
  "primary",
  "primary-foreground",
  "secondary",
  "secondary-foreground",
  "muted",
  "muted-foreground",
  "subtle-foreground",
  "accent",
  "accent-foreground",
  "selection",
  "selection-foreground",
  "destructive",
  "success",
  "warning",
  "info",
  "border-subtle",
  "border",
  "input",
  "ring",
  "sidebar",
  "chart-1",
  "chart-2",
  "chart-3",
  "chart-4",
  "chart-5",
  "cat-1",
  "cat-2",
  "cat-3",
  "cat-4",
  "cat-5",
  "cat-6",
  "thread-user",
  "thread-context",
] as const

export type Token = (typeof TOKENS)[number]

// Accent-derived monochrome/tinted chart ramp
const CHARTS = {
  "chart-1": { l: 0.84, v: 0.55 },
  "chart-2": { l: 0.62, v: 0.85 },
  "chart-3": { l: 0.5, v: 0.85 },
  "chart-4": { l: 0.41, v: 0.75 },
  "chart-5": { l: 0.31, v: 0.65 },
}

// Fixed-hue categorical palette (stays distinguishable for node ports & timeline tracks even in Neutral vivid=0)
const CATEGORICAL_LIGHT = {
  "cat-1": { l: 0.54, chroma: 0.15, hue: 255 }, // cobalt
  "cat-2": { l: 0.54, chroma: 0.135, hue: 155 }, // emerald
  "cat-3": { l: 0.58, chroma: 0.145, hue: 55 }, // amber
  "cat-4": { l: 0.54, chroma: 0.16, hue: 305 }, // violet
  "cat-5": { l: 0.55, chroma: 0.155, hue: 15 }, // coral
  "cat-6": { l: 0.53, chroma: 0.12, hue: 198 }, // teal
}

const CATEGORICAL_DARK = {
  "cat-1": { l: 0.72, chroma: 0.14, hue: 255 },
  "cat-2": { l: 0.74, chroma: 0.135, hue: 155 },
  "cat-3": { l: 0.78, chroma: 0.135, hue: 68 },
  "cat-4": { l: 0.73, chroma: 0.145, hue: 305 },
  "cat-5": { l: 0.72, chroma: 0.145, hue: 20 },
  "cat-6": { l: 0.74, chroma: 0.115, hue: 198 },
}

/**
 * Lightness & alpha steps per mode (APCA-calibrated):
 * - Light: background L=0.982 lets white L=1.0 controls/cards lift cleanly; well L=0.946 recesses stages & tracks.
 * - Dark: well L=0.122 -> sidebar L=0.138 -> background L=0.158 -> card L=0.198 -> popover L=0.228;
 *   alpha-relative muted/secondary/accent stay consistent when nested inside cards or popovers.
 */
export const STEPS: Record<Mode, Record<Token, Step>> = {
  light: {
    stage: { l: 0.938, chroma: 0, hue: 0 },
    well: { l: 0.946, c: 0.8 },
    sidebar: { l: 0.964, c: 0.7 },
    background: { l: 0.982, c: 0.45 },
    foreground: { l: 0.165, c: 0.8 },
    card: { l: 1, c: 0.25 },
    "card-foreground": { l: 0.165, c: 0.8 },
    popover: { l: 1, c: 0.2 },
    "popover-foreground": { l: 0.165, c: 0.8 },
    primary: { l: 0.21, to: 0.5, dip: 0.06, c: 0.8, v: 1 },
    "primary-foreground": { l: 0.985, c: 0.4 },
    secondary: { l: 0.165, c: 0.8, alpha: 0.05 },
    "secondary-foreground": { l: 0.2, c: 0.8 },
    muted: { l: 0.165, c: 0.8, alpha: 0.045 },
    "muted-foreground": { l: 0.44, to: 0.43, c: 1 },
    "subtle-foreground": { l: 0.555, c: 0.9 },
    accent: { l: 0.165, to: 0.42, c: 0.8, v: 0.35, alpha: 0.075 },
    "accent-foreground": { l: 0.18, c: 0.8 },
    selection: { l: 0.53, chroma: 0.165, hue: 255 },
    "selection-foreground": { l: 0.985, chroma: 0.005, hue: 255 },
    destructive: { l: 0.55, chroma: 0.21, hue: 26 },
    success: { l: 0.51, chroma: 0.14, hue: 152 },
    warning: { l: 0.55, chroma: 0.14, hue: 66 },
    info: { l: 0.53, chroma: 0.155, hue: 255 },
    "border-subtle": { l: 0.165, c: 0.8, alpha: 0.065 },
    border: { l: 0.165, c: 0.8, alpha: 0.115 },
    input: { l: 0.165, c: 0.8, alpha: 0.22 },
    ring: { l: 0.56, c: 0.5, v: 0.85 },
    ...CHARTS,
    ...CATEGORICAL_LIGHT,
    "thread-user": { l: 0.53, chroma: 0.155, hue: 255 },
    "thread-context": { l: 0.55, chroma: 0.12, hue: 65 },
  },
  dark: {
    stage: { l: 0.115, chroma: 0, hue: 0 },
    well: { l: 0.122, c: 0.7 },
    sidebar: { l: 0.138, c: 0.75 },
    background: { l: 0.158, c: 0.85 },
    foreground: { l: 0.935, c: 0.45 },
    card: { l: 0.198, c: 0.95 },
    "card-foreground": { l: 0.935, c: 0.45 },
    popover: { l: 0.228, c: 1.05 },
    "popover-foreground": { l: 0.935, c: 0.45 },
    primary: { l: 0.92, to: 0.78, c: 0.8, v: 1 },
    "primary-foreground": { l: 0.145, c: 1.0 },
    secondary: { l: 1, c: 0.8, alpha: 0.075 },
    "secondary-foreground": { l: 0.935, c: 0.45 },
    muted: { l: 1, c: 0.8, alpha: 0.055 },
    "muted-foreground": { l: 0.77, c: 1.1 },
    "subtle-foreground": { l: 0.685, c: 1 },
    accent: { l: 1, to: 0.74, c: 0.8, v: 0.35, alpha: 0.105 },
    "accent-foreground": { l: 0.95, c: 0.45 },
    selection: { l: 0.66, chroma: 0.155, hue: 255 },
    "selection-foreground": { l: 0.985, chroma: 0.005, hue: 255 },
    destructive: { l: 0.7, chroma: 0.185, hue: 23 },
    success: { l: 0.74, chroma: 0.145, hue: 152 },
    warning: { l: 0.79, chroma: 0.14, hue: 75 },
    info: { l: 0.73, chroma: 0.135, hue: 255 },
    "border-subtle": { l: 1, c: 0.8, alpha: 0.06 },
    border: { l: 1, c: 0.8, alpha: 0.11 },
    input: { l: 1, c: 0.8, alpha: 0.21 },
    ring: { l: 0.62, c: 0.5, v: 0.85 },
    ...CHARTS,
    ...CATEGORICAL_DARK,
    "thread-user": { l: 0.73, chroma: 0.135, hue: 255 },
    "thread-context": { l: 0.78, chroma: 0.12, hue: 75 },
  },
}

// Absolutely keeps its warm paper, graphite ink, and terracotta focus identity with calibrated elevation steps.
const paper = { l: 0.978, chroma: 0.003, hue: 106 }
const ink = { l: 0.255, chroma: 0.004, hue: 106 }
const terracotta = { l: 0.667, chroma: 0.108, hue: 42 }
const ABSOLUTELY: Record<Mode, Partial<Record<Token, Step>>> = {
  light: {
    well: { l: 0.944, chroma: 0.0035, hue: 106 },
    sidebar: { l: 0.962, chroma: 0.003, hue: 106 },
    background: paper,
    foreground: ink,
    card: { l: 0.996, chroma: 0.002, hue: 106 },
    "card-foreground": ink,
    popover: { l: 0.998, chroma: 0.002, hue: 106 },
    "popover-foreground": ink,
    primary: { l: 0.5, chroma: 0.108, hue: 39 },
    ring: terracotta,
  },
  dark: {
    well: { l: 0.215, chroma: 0.0035, hue: 106 },
    sidebar: { l: 0.235, chroma: 0.0035, hue: 106 },
    background: { l: 0.258, chroma: 0.0036, hue: 106 },
    foreground: { l: 0.955, chroma: 0.0026, hue: 106 },
    card: { l: 0.295, chroma: 0.004, hue: 106 },
    "card-foreground": { l: 0.955, chroma: 0.0026, hue: 106 },
    popover: { l: 0.32, chroma: 0.004, hue: 106 },
    "popover-foreground": { l: 0.955, chroma: 0.0026, hue: 106 },
    accent: { l: 0.92, chroma: 0.04, hue: 42, alpha: 0.12 },
    "muted-foreground": { l: 0.815, chroma: 0.011, hue: 90 },
    "subtle-foreground": { l: 0.74, chroma: 0.009, hue: 90 },
    primary: { l: 0.77, chroma: 0.108, hue: 42 },
    "primary-foreground": { l: 0.145, chroma: 0.008, hue: 42 },
    ring: terracotta,
  },
}

/** A colour in OKLCH, `alpha` 1 where opaque. */
export type Oklch = { l: number; c: number; h: number; alpha: number }

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

/** A theme within its bounds: the hue turned into 0–360, tint and vivid held to 0–100. */
export const bounded = (t: Theme): Theme => ({
  hue: ((t.hue % 360) + 360) % 360,
  tint: clamp(t.tint, 0, 100),
  vivid: clamp(t.vivid, 0, 100),
})

/** A step's colour in a theme, as theme.css computes it. */
export function colourOf(step: Step, theme: Theme): Oklch {
  if ("chroma" in step) {
    return { l: step.l, c: step.chroma, h: step.hue, alpha: step.alpha ?? 1 }
  }

  const { hue, tint, vivid } = bounded(theme)
  const reach = Math.min(1, vivid / VIVID_FULL)
  const bright = (1 + Math.cos(((hue - BRIGHT_HUE) * Math.PI) / 180)) / 2
  const l = step.l + ((step.to ?? step.l) - step.l) * reach - (step.dip ?? 0) * reach * bright

  return {
    l,
    c: (step.c ?? 0) * (tint / 100) * TINT_CHROMA + (step.v ?? 0) * (vivid / 100) * VIVID_CHROMA,
    h: hue,
    alpha: step.alpha ?? 1,
  }
}

/** Every token's colour in a theme and mode. Pass a preset id to include its fixed colors. */
export function derive(choice: Theme | PresetId, mode: Mode): Record<Token, Oklch> {
  const theme = typeof choice === "string" ? presetOf(choice) : choice
  const steps = choice === "absolutely" ? { ...STEPS[mode], ...ABSOLUTELY[mode] } : STEPS[mode]

  return Object.fromEntries(TOKENS.map((token) => [token, colourOf(steps[token], theme)])) as Record<Token, Oklch>
}

/** The custom properties a theme is given to the page by, on the element whose tokens follow it. */
export const VARS = { hue: "--theme-hue", tint: "--theme-tint", vivid: "--theme-vivid" } as const

/** A theme as those properties. */
export const varsOf = (theme: Theme): Record<string, string> => {
  const t = bounded(theme)

  return { [VARS.hue]: String(t.hue), [VARS.tint]: String(t.tint), [VARS.vivid]: String(t.vivid) }
}

const num = (n: number) => String(Number(n.toFixed(4)))

/** A step as CSS, over the properties: what the browser computes whenever they change. */
function cssOf(step: Step): string {
  if ("chroma" in step) {
    return `oklch(${num(step.l)} ${num(step.chroma)} ${num(step.hue)}${step.alpha === undefined ? "" : ` / ${num(step.alpha * 100)}%`})`
  }

  const moves = [
    step.to !== undefined && step.to !== step.l && ` + ${num(step.to - step.l)} * var(--vivid-reach)`,
    step.dip && ` - ${num(step.dip)} * var(--vivid-reach) * var(--bright)`,
  ]
  const l = moves.some(Boolean) ? `calc(${num(step.l)}${moves.filter(Boolean).join("")})` : num(step.l)
  const weighted = (name: string, w: number | undefined) => (w ? (w === 1 ? `var(${name})` : `var(${name}) * ${num(w)}`) : "")
  const parts = [weighted("--tint-chroma", step.c), weighted("--vivid-chroma", step.v)].filter(Boolean)
  const c = parts.length === 0 ? "0" : `calc(${parts.join(" + ")})`

  return `oklch(${l} ${c} var(${VARS.hue})${step.alpha === undefined ? "" : ` / ${num(step.alpha * 100)}%`})`
}

/**
 * theme.css: the derivation, for the page's root and for any element that takes a theme of its own by data-theme and the
 * numbers, in the mode of the page, or in its own by the class dark or light.
 */
export function css(): string {
  const block = (mode: Mode) => TOKENS.map((token) => `  --${token}: ${cssOf(STEPS[mode][token])};`).join("\n")
  const absolutely = (mode: Mode) =>
    Object.entries(ABSOLUTELY[mode])
      .map(([token, step]) => `  --${token}: ${cssOf(step)};`)
      .join("\n")
  const helpers = [
    `  --tint-chroma: calc(clamp(0, var(${VARS.tint}), 100) / 100 * ${TINT_CHROMA});`,
    `  --vivid-chroma: calc(clamp(0, var(${VARS.vivid}), 100) / 100 * ${VIVID_CHROMA});`,
    `  --vivid-reach: min(1, clamp(0, var(${VARS.vivid}), 100) / ${VIVID_FULL});`,
    `  --bright: calc((1 + cos((var(${VARS.hue}) - ${BRIGHT_HUE}) * 1deg)) / 2);`,
  ].join("\n")

  return [
    "/* Generated by sdk/ui/theme.ts from STEPS — edit there and run `bun sdk/ui/theme.ts`. Verified by tests/sdk/theme.spec.ts. */",
    "/* Default theme numbers (Neutral). Baba Studio sets these on :root from user/workspace/local settings. */",
    `:root {\n  ${VARS.hue}: 0;\n  ${VARS.tint}: 0;\n  ${VARS.vivid}: 0;\n}`,
    "",
    `:root,\n[data-theme] {\n${helpers}\n${block("light")}\n}`,
    "",
    `.dark,\n.dark [data-theme]:not(.light) {\n${block("dark")}\n}`,
    "",
    `[data-theme="absolutely"] {\n${absolutely("light")}\n}`,
    "",
    `.dark[data-theme="absolutely"],\n.dark [data-theme="absolutely"]:not(.light) {\n${absolutely("dark")}\n}`,
    "",
  ].join("\n")
}

if (import.meta.main) void Bun.write(new URL("./theme.css", import.meta.url), css())
