// The shared canvas library and the document used by both the viewer and the agent's render.
import { derive, type PresetId, type Theme } from "babavoss/kit/index.ts"

export type Mode = "light" | "dark"
export type Appearance = { mode: Mode; scale: number; reduced: boolean; theme: Theme | PresetId }
export const neutral: Appearance = { mode: "light", scale: 100, reduced: false, theme: { hue: 0, tint: 0, vivid: 0 } }
// The host can scroll to a section. Canvas scripts remain disabled by both the sandbox and the content policy.
export const frameSandbox = "allow-same-origin"

const library = `
  html {
    --accent: var(--primary);
    --canvas-rule: color-mix(in oklab, var(--primary) 55%, var(--border));
    --font-sans: system-ui, sans-serif;
    --font-mono: ui-monospace, monospace;
    font-family: var(--font-sans);
    line-height: 1.55;
    color: var(--foreground);
    background: var(--background);
  }
  *, *::before, *::after { box-sizing: border-box }
  body { margin: 0 }
  .canvas { max-width: 62rem; margin-inline: auto; padding: clamp(1.25rem, 5vw, 3.5rem) }
  .canvas > * + * { margin-block-start: 2rem }
  .canvas h1, .canvas h2, .canvas h3 { margin-block: 0 .45rem; line-height: 1.2; text-wrap: balance }
  .canvas h1 { font-size: clamp(1.8rem, 5vw, 3rem); letter-spacing: -.04em }
  .canvas h2 { font-size: 1.25rem }
  .canvas p { max-width: 65ch; margin-block: .4rem 0 }
  .canvas-muted { color: var(--muted-foreground) }
  .canvas-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr)); gap: .75rem }
  .canvas-card { min-width: 0; padding: 1rem; border: 1px solid var(--border); border-radius: .6rem }
  .canvas-callout { padding: .8rem 1rem; border-inline-start: .2rem solid var(--canvas-rule); background: var(--muted) }
  .canvas-callout > :first-child { margin-block-start: 0 }
  .canvas-figure { margin-inline: 0 }
  .canvas-figure figcaption { margin-top: .55rem; color: var(--muted-foreground); font-size: .9em }
  .canvas svg { display: block; max-width: 100%; height: auto }
  .canvas .canvas-table { overflow-x: auto }
  .canvas table { width: 100%; border-collapse: collapse; text-align: start }
  .canvas th, .canvas td { padding: .55rem .65rem; border-bottom: 1px solid var(--border); text-align: start }
  .canvas th { background: var(--muted); font-weight: 600 }
  .canvas caption { text-align: start; color: var(--muted-foreground); margin-block-end: .5rem }
  .canvas section[id] { scroll-margin-block-start: 1rem }
  .canvas section[data-canvas-target] { outline: 1px solid var(--ring); outline-offset: .5rem; border-radius: .25rem }
  .canvas a { color: var(--primary); text-underline-offset: .15em }
  .canvas code { font: .9em var(--font-mono) }
  .canvas pre { margin-block: .75rem 0; padding: .85rem 1rem; overflow: auto; background: var(--muted); border-radius: .5rem }
  .canvas pre code { line-height: 1.55 }
  .canvas-diff ins, .canvas-diff del { text-decoration: none }
  .canvas-diff ins { color: var(--success) }
  .canvas-diff del { color: var(--destructive) }
`

const policy = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'"

export function documentOf(html: string, { mode, scale, reduced, theme }: Appearance) {
  const colors = Object.entries(derive(theme, mode)).map(([key, { l, c, h, alpha }]) => `--${key}:oklch(${l} ${c} ${h} / ${alpha});`).join("")
  return `<!doctype html>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
html { color-scheme: ${mode}; font-size: ${scale}%; ${colors} }
${library}
${reduced ? "* { animation: none !important; transition: none !important; scroll-behavior: auto !important }" : ""}
</style>
${html.replace(/^\s*<!doctype html>/i, "")}`
}
