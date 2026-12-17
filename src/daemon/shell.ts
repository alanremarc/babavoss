// BabaShell multi-route viewer SPA with main-parity OKLCH theming, 44px icon rail, warm GPU-stacked frames, calm Home, and root places

import { basename } from "node:path"
import { DEFAULT_SHELL_SETTINGS } from "../contracts/index.ts"
import type { ShellSettings } from "../contracts/index.ts"

export interface ShellRenderOptions {
  readonly port: number
  readonly token: string
  readonly projectDir: string
  readonly version?: string
  readonly settings?: ShellSettings
}

export function renderShellHtml(options: ShellRenderOptions): string {
  const bootstrapJson = JSON.stringify({
    port: options.port,
    token: options.token,
    projectDir: options.projectDir,
    projectName: basename(options.projectDir) || "workspace",
    version: options.version ?? "0.2.0",
    settings: options.settings ?? DEFAULT_SHELL_SETTINGS,
  })

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>babavoss</title>
  <style>
    /* OKLCH theme engine matching main's ui/kit/theme.css */
    :root {
      --theme-hue: 0;
      --theme-tint: 0;
      --theme-vivid: 0;
      --radius: 8px;
      --font-sans: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      --font-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    }

    :root,
    [data-theme] {
      --tint-chroma: calc(clamp(0, var(--theme-tint), 100) / 100 * 0.03);
      --vivid-chroma: calc(clamp(0, var(--theme-vivid), 100) / 100 * 0.2);
      --vivid-reach: min(1, clamp(0, var(--theme-vivid), 100) / 60);
      --bright: calc((1 + cos((var(--theme-hue) - 200) * 1deg)) / 2);
      --background: oklch(1 calc(var(--tint-chroma) * 0.5) var(--theme-hue));
      --foreground: oklch(0.145 calc(var(--tint-chroma)) var(--theme-hue));
      --card: oklch(1 calc(var(--tint-chroma) * 0.4) var(--theme-hue));
      --card-foreground: oklch(0.145 calc(var(--tint-chroma)) var(--theme-hue));
      --popover: oklch(1 calc(var(--tint-chroma) * 0.4) var(--theme-hue));
      --popover-foreground: oklch(0.145 calc(var(--tint-chroma)) var(--theme-hue));
      --primary: oklch(calc(0.205 + 0.352 * var(--vivid-reach) - 0.08 * var(--vivid-reach) * var(--bright)) calc(var(--tint-chroma) + var(--vivid-chroma)) var(--theme-hue));
      --primary-foreground: oklch(0.985 calc(var(--tint-chroma) * 0.6) var(--theme-hue));
      --secondary: oklch(0.97 calc(var(--tint-chroma)) var(--theme-hue));
      --secondary-foreground: oklch(0.205 calc(var(--tint-chroma)) var(--theme-hue));
      --muted: oklch(0.97 calc(var(--tint-chroma) * 1.3) var(--theme-hue));
      --muted-foreground: oklch(calc(0.54 + -0.042 * var(--vivid-reach)) calc(var(--tint-chroma) * 1.2) var(--theme-hue));
      --accent: oklch(calc(0.97 + -0.03 * var(--vivid-reach)) calc(var(--tint-chroma) * 1.3 + var(--vivid-chroma) * 0.24) var(--theme-hue));
      --accent-foreground: oklch(0.205 calc(var(--tint-chroma)) var(--theme-hue));
      --destructive: oklch(0.577 0.245 27.325);
      --success: oklch(0.53 0.14 150);
      --warning: oklch(0.56 0.14 65);
      --info: oklch(0.55 0.16 255);
      --border: oklch(0.922 calc(var(--tint-chroma) * 1.4) var(--theme-hue));
      --input: oklch(0.922 calc(var(--tint-chroma) * 1.6) var(--theme-hue));
      --ring: oklch(0.708 calc(var(--tint-chroma) * 0.5 + var(--vivid-chroma) * 0.8) var(--theme-hue));
      --sidebar: oklch(0.985 calc(var(--tint-chroma)) var(--theme-hue));
    }

    .dark,
    .dark [data-theme]:not(.light) {
      --background: oklch(0.145 calc(var(--tint-chroma) * 0.8) var(--theme-hue));
      --foreground: oklch(0.985 calc(var(--tint-chroma) * 0.5) var(--theme-hue));
      --card: oklch(0.205 calc(var(--tint-chroma)) var(--theme-hue));
      --card-foreground: oklch(0.985 calc(var(--tint-chroma) * 0.5) var(--theme-hue));
      --popover: oklch(0.205 calc(var(--tint-chroma) * 1.2) var(--theme-hue));
      --popover-foreground: oklch(0.985 calc(var(--tint-chroma) * 0.5) var(--theme-hue));
      --primary: oklch(calc(0.922 + -0.25 * var(--vivid-reach)) calc(var(--tint-chroma) + var(--vivid-chroma)) var(--theme-hue));
      --primary-foreground: oklch(0.205 calc(var(--tint-chroma) * 1.6) var(--theme-hue));
      --secondary: oklch(0.269 calc(var(--tint-chroma) * 1.2) var(--theme-hue));
      --secondary-foreground: oklch(0.985 calc(var(--tint-chroma) * 0.5) var(--theme-hue));
      --muted: oklch(0.269 calc(var(--tint-chroma) * 2) var(--theme-hue));
      --muted-foreground: oklch(0.708 calc(var(--tint-chroma) * 1.6) var(--theme-hue));
      --accent: oklch(calc(0.269 + 0.041 * var(--vivid-reach)) calc(var(--tint-chroma) * 2 + var(--vivid-chroma) * 0.24) var(--theme-hue));
      --accent-foreground: oklch(0.985 calc(var(--tint-chroma) * 0.5) var(--theme-hue));
      --destructive: oklch(0.704 0.191 22.216);
      --success: oklch(0.74 0.15 150);
      --warning: oklch(0.8 0.14 75);
      --info: oklch(0.72 0.13 255);
      --border: oklch(1 calc(var(--tint-chroma) * 1.4) var(--theme-hue) / 10%);
      --input: oklch(1 calc(var(--tint-chroma) * 1.6) var(--theme-hue) / 15%);
      --ring: oklch(0.556 calc(var(--tint-chroma) * 0.5 + var(--vivid-chroma) * 0.8) var(--theme-hue));
      --sidebar: oklch(0.205 calc(var(--tint-chroma)) var(--theme-hue));
    }

    [data-theme="absolutely"] {
      --background: oklch(0.9816 0.0026 106.4479);
      --foreground: oklch(0.2964 0.0036 106.6142);
      --card: oklch(0.9816 0.0026 106.4479);
      --card-foreground: oklch(0.2964 0.0036 106.6142);
      --popover: oklch(0.9816 0.0026 106.4479);
      --popover-foreground: oklch(0.2964 0.0036 106.6142);
      --sidebar: oklch(0.9666 0.0026 106.4488);
      --primary: oklch(0.5187 0.1082 38.8055);
      --ring: oklch(0.667 0.1081 42.0301);
    }

    .dark[data-theme="absolutely"],
    .dark [data-theme="absolutely"]:not(.light) {
      --background: oklch(0.2964 0.0036 106.6142);
      --foreground: oklch(0.9816 0.0026 106.4479);
      --card: oklch(0.2964 0.0036 106.4479);
      --card-foreground: oklch(0.9816 0.0026 106.4479);
      --popover: oklch(0.2964 0.0036 106.4479);
      --popover-foreground: oklch(0.9816 0.0026 106.4479);
      --sidebar: oklch(0.3361 0.0034 106.5833);
      --accent: oklch(0.365 0.028 42.0301);
      --muted-foreground: oklch(0.7574 0.0118 89.7481);
      --primary: oklch(0.731 0.1081 42.0301);
      --ring: oklch(0.667 0.1081 42.0301);
    }

    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      height: 100%;
      background: var(--background);
      color: var(--foreground);
      font-family: var(--font-sans);
      font-size: 13px;
      line-height: 1.45;
      -webkit-font-smoothing: antialiased;
    }
    button, input { font: inherit; color: inherit; }

    /* Shell frame: 44px icon rail + flex stage */
    .shell-app {
      display: flex;
      height: 100dvh;
      min-height: 256px;
      overflow: hidden;
      background: var(--background);
    }
    .shell-app.side-right { flex-direction: row-reverse; }

    /* 44px vertical icon rail matching host/shell/ui/rail/rail.tsx */
    .rail {
      position: relative;
      z-index: 20;
      width: 44px;
      flex-shrink: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      background: var(--sidebar);
      border-right: 1px solid var(--border);
      user-select: none;
    }
    .shell-app.side-right .rail {
      border-right: 0;
      border-left: 1px solid var(--border);
    }
    .rail-list {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      width: 100%;
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      overscroll-behavior-y: contain;
      padding: 8px 0;
      scrollbar-width: none;
    }
    .rail-list::-webkit-scrollbar { display: none; }
    .rail-list.dragging { cursor: grabbing; }

    .rail-pill-wrap {
      position: relative;
      display: grid;
      place-items: center;
      flex-shrink: 0;
      border-radius: 999px;
    }
    .rail-pill-wrap.lifted {
      z-index: 30;
      background: var(--sidebar);
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.25), 0 0 0 1px color-mix(in oklch, var(--foreground) 10%, transparent);
    }
    .rail-pill {
      position: relative;
      display: grid;
      place-items: center;
      width: 28px;
      height: 28px;
      border-radius: 999px;
      border: 0;
      background: transparent;
      color: var(--muted-foreground);
      cursor: pointer;
      outline: none;
      transition: background-color 120ms ease, color 120ms ease;
    }
    .rail-pill svg { width: 14px; height: 14px; stroke-width: 1.85; }
    .rail-pill:hover {
      background: color-mix(in oklch, var(--foreground) 6%, transparent);
      color: var(--foreground);
    }
    .rail-pill:focus-visible {
      box-shadow: 0 0 0 2px color-mix(in oklch, var(--ring) 60%, transparent);
      color: var(--foreground);
    }
    .rail-pill[data-active="true"] {
      background: color-mix(in oklch, var(--foreground) 11%, transparent);
      color: var(--foreground);
    }
    .rail-pill[data-unopened="true"] {
      color: color-mix(in oklch, var(--muted-foreground) 45%, transparent);
    }
    .rail-pill[data-unopened="true"]:hover {
      background: color-mix(in oklch, var(--foreground) 4%, transparent);
      color: var(--muted-foreground);
    }

    .rail-sep {
      width: 18px;
      height: 1px;
      background: var(--border);
      margin: 2px 0;
      flex-shrink: 0;
    }

    /* Corner mark dot (ring-2 ring-sidebar) */
    .rail-mark-box {
      pointer-events: none;
      position: absolute;
      top: 3px;
      left: 3px;
      z-index: 20;
      width: 22px;
      height: 22px;
    }
    .rail-mark {
      position: absolute;
      top: 0;
      right: 0;
      width: 6px;
      height: 6px;
      border-radius: 999px;
      box-shadow: 0 0 0 2px var(--sidebar);
    }
    .rail-mark.unread { background: var(--primary); }
    .rail-mark.headless { background: var(--info); }
    .rail-mark.alert { width: 7px; height: 7px; background: var(--destructive); }
    @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.4; } }
    .rail-mark.pulse { animation: pulse 1.6s ease-in-out infinite; }

    /* Main stage & warm stacked TabContent */
    .stage {
      position: relative;
      flex: 1;
      min-width: 0;
      min-height: 0;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      background: var(--background);
    }
    .tab-panel {
      position: absolute;
      inset: 0;
      display: flex;
      flex-direction: column;
      min-height: 0;
      background: var(--background);
    }
    .tab-panel.hidden {
      visibility: hidden;
      pointer-events: none;
      z-index: 0;
    }
    .tab-panel.visible {
      visibility: visible;
      z-index: 10;
    }
    .page-iframe {
      flex: 1;
      width: 100%;
      height: 100%;
      border: 0;
      display: block;
      background: var(--background);
    }

    /* Razor-thin 2px edge loading hairline (main's LoadingLine) */
    @keyframes baba-load-slide {
      0% { transform: translateX(-100%) scaleX(0.35); }
      50% { transform: translateX(30%) scaleX(0.6); }
      100% { transform: translateX(120%) scaleX(0.35); }
    }
    .loading-line {
      pointer-events: none;
      position: absolute;
      left: 0;
      right: 0;
      top: 0;
      z-index: 40;
      height: 2px;
      overflow: hidden;
    }
    .loading-line span {
      display: block;
      height: 100%;
      width: 50%;
      border-radius: 999px;
      background: color-mix(in oklch, var(--primary) 70%, transparent);
      animation: baba-load-slide 1.1s cubic-bezier(0.4, 0, 0.2, 1) infinite;
    }
    :root[data-motion="reduced"] .loading-line span,
    :root[data-motion="reduced"] .rail-mark.pulse {
      animation: none;
    }
    @media (prefers-reduced-motion: reduce) {
      :root:not([data-motion]) .loading-line span,
      :root:not([data-motion]) .rail-mark.pulse {
        animation: none;
      }
    }

    /* Centered non-shifting Overlay alerts (main's Overlay) */
    .overlay {
      pointer-events: none;
      position: absolute;
      left: 0;
      right: 0;
      top: 0;
      z-index: 30;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      padding: 8px;
    }
    .overlay > * {
      pointer-events: auto;
      max-width: 576px;
    }
    .alert-pill {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 8px 12px;
      border-radius: var(--radius);
      background: var(--popover);
      color: var(--popover-foreground);
      border: 1px solid var(--border);
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.16);
      font-size: 12.5px;
    }
    .alert-pill.warn {
      border-color: color-mix(in oklch, var(--warning) 45%, var(--border));
    }
    .alert-pill.destructive {
      border-color: color-mix(in oklch, var(--destructive) 45%, var(--border));
    }

    /* Calm waiting Home (main's Desktop + Foot) */
    .home-wrap {
      display: flex;
      flex-direction: column;
      align-items: center;
      flex: 1;
      min-height: 0;
      overflow: auto;
      padding: 16px;
    }
    .home-center {
      margin: auto 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 14px;
      max-width: 420px;
      text-align: center;
    }
    .home-prompt {
      font-size: 12.5px;
      color: var(--muted-foreground);
    }
    .recent-chips {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 6px;
    }
    .foot {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 4px 12px;
      padding-top: 8px;
      font-size: 11.5px;
      color: var(--muted-foreground);
    }
    .foot-btn {
      background: transparent;
      border: 0;
      cursor: pointer;
      font-weight: 500;
      color: color-mix(in oklch, var(--foreground) 75%, transparent);
    }
    .foot-btn:hover { color: var(--foreground); }

    /* Root Workbench places (/skills, /permissions, /audit, /settings) */
    .root-wrap {
      display: flex;
      flex-direction: column;
      flex: 1;
      min-height: 0;
      overflow: hidden;
    }
    .root-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      height: 44px;
      padding: 0 20px;
      border-bottom: 1px solid var(--border);
      background: var(--background);
      flex-shrink: 0;
    }
    .root-tabs {
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .root-tab {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 5px 10px;
      border-radius: 6px;
      border: 0;
      background: transparent;
      color: var(--muted-foreground);
      font-size: 12.5px;
      font-weight: 500;
      cursor: pointer;
    }
    .root-tab:hover {
      background: color-mix(in oklch, var(--foreground) 5%, transparent);
      color: var(--foreground);
    }
    .root-tab.active {
      background: var(--secondary);
      color: var(--foreground);
    }
    .root-body {
      flex: 1;
      overflow-y: auto;
      padding: 20px 24px 32px;
      display: flex;
      flex-direction: column;
      gap: 18px;
      max-width: 960px;
      width: 100%;
    }
    .section-head h1 { font-size: 16px; font-weight: 600; letter-spacing: -0.01em; }
    .section-head p { font-size: 12.5px; color: var(--muted-foreground); margin-top: 2px; }
    .sub-label {
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--muted-foreground);
      margin-bottom: 8px;
    }

    .grid-cards {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
      gap: 10px;
    }
    .card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 9px;
    }
    .card-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .card-name {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      font-weight: 600;
      font-size: 13.5px;
    }
    .card-name svg { width: 14px; height: 14px; color: var(--muted-foreground); }
    .card-desc { font-size: 12.5px; color: var(--muted-foreground); }
    .card-meta { font-family: var(--font-mono); font-size: 11px; color: var(--muted-foreground); }
    .card-actions { display: flex; gap: 6px; flex-wrap: wrap; margin-top: auto; padding-top: 2px; }

    .btn {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 5px 10px;
      border-radius: 6px;
      border: 1px solid var(--border);
      background: var(--background);
      color: var(--foreground);
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
      text-decoration: none;
    }
    .btn:hover { background: var(--secondary); }
    .btn.primary {
      background: var(--primary);
      border-color: var(--primary);
      color: var(--primary-foreground);
    }
    .btn.primary:hover { opacity: 0.9; }
    .btn.danger { color: var(--destructive); }
    .btn.danger:hover { background: color-mix(in oklch, var(--destructive) 10%, transparent); border-color: color-mix(in oklch, var(--destructive) 35%, transparent); }
    .btn.ghost { border-color: transparent; background: transparent; }
    .btn.ghost:hover { background: var(--secondary); }

    .badge {
      display: inline-flex;
      align-items: center;
      padding: 1px 6px;
      border-radius: 999px;
      font-family: var(--font-mono);
      font-size: 10.5px;
      background: var(--secondary);
      color: var(--muted-foreground);
      white-space: nowrap;
    }
    .badge.ok { background: color-mix(in oklch, var(--success) 14%, transparent); color: var(--success); }
    .badge.info { background: color-mix(in oklch, var(--info) 14%, transparent); color: var(--info); }
    .badge.warn { background: color-mix(in oklch, var(--warning) 16%, transparent); color: var(--warning); }
    .badge.danger { background: color-mix(in oklch, var(--destructive) 14%, transparent); color: var(--destructive); }

    .table-wrap {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      overflow-x: auto;
    }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { text-align: left; padding: 9px 12px; border-bottom: 1px solid var(--border); vertical-align: top; }
    th { font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted-foreground); font-weight: 600; }
    tr:last-child td { border-bottom: 0; }
    .mono { font-family: var(--font-mono); }
    .muted { color: var(--muted-foreground); }
    .input {
      background: var(--background);
      border: 1px solid var(--input);
      border-radius: 6px;
      padding: 5px 9px;
      font-size: 12px;
      outline: none;
    }
    .input:focus { border-color: var(--ring); }

    /* Settings controls */
    .setting-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 12px 14px;
      border-bottom: 1px solid var(--border);
      flex-wrap: wrap;
    }
    .setting-row:last-child { border-bottom: 0; }
    .setting-title { font-weight: 500; font-size: 13px; }
    .setting-desc { font-size: 12px; color: var(--muted-foreground); }
    .seg-group {
      display: inline-flex;
      background: var(--secondary);
      border-radius: 6px;
      padding: 2px;
      gap: 2px;
    }
    .seg-btn {
      border: 0;
      background: transparent;
      color: var(--muted-foreground);
      padding: 4px 10px;
      border-radius: 5px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
    }
    .seg-btn.active {
      background: var(--background);
      color: var(--foreground);
      box-shadow: 0 1px 2px rgba(0,0,0,0.08);
    }
    .slider-row { display: flex; align-items: center; gap: 8px; font-family: var(--font-mono); font-size: 11px; color: var(--muted-foreground); }
    .slider-row input[type="range"] { width: 120px; accent-color: var(--primary); }

    /* Tooltip & Context Menu (matching shadcn popover/tooltip) */
    .tooltip {
      position: fixed;
      z-index: 60;
      pointer-events: none;
      padding: 4px 8px;
      border-radius: 6px;
      background: var(--foreground);
      color: var(--background);
      font-size: 11.5px;
      font-weight: 500;
      white-space: nowrap;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.22);
      transform: translateY(-50%);
    }
    .ctx-menu {
      position: fixed;
      z-index: 70;
      min-width: 176px;
      padding: 4px;
      border-radius: var(--radius);
      background: var(--popover);
      color: var(--popover-foreground);
      border: 1px solid var(--border);
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.28);
      display: flex;
      flex-direction: column;
      gap: 1px;
    }
    .ctx-item {
      display: flex;
      align-items: center;
      gap: 8px;
      width: 100%;
      padding: 6px 8px;
      border: 0;
      border-radius: 5px;
      background: transparent;
      color: var(--popover-foreground);
      font-size: 12px;
      cursor: pointer;
      text-align: left;
      text-decoration: none;
    }
    .ctx-item:hover { background: var(--accent); color: var(--accent-foreground); }
    .ctx-item.danger { color: var(--destructive); }
    .ctx-item.danger:hover { background: color-mix(in oklch, var(--destructive) 12%, transparent); }
    .ctx-item svg { width: 13px; height: 13px; opacity: 0.8; }
    .ctx-sep { height: 1px; background: var(--border); margin: 3px 4px; }

    /* Bottom-right subtle toast */
    .toasts {
      position: fixed;
      right: 14px;
      bottom: 14px;
      z-index: 55;
      display: flex;
      flex-direction: column;
      gap: 6px;
      pointer-events: none;
    }
    .toast-item {
      pointer-events: auto;
      background: var(--popover);
      color: var(--popover-foreground);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 7px 11px;
      font-size: 12px;
      box-shadow: 0 6px 18px rgba(0, 0, 0, 0.2);
    }
  </style>
</head>
<body>
  <div id="app" class="shell-app"></div>
  <script>
    window.__BABASHELL__ = ${bootstrapJson};
    (() => {
      const cfg = window.__BABASHELL__;
      const ORDER_KEY = "babashell.railOrder.v1";
      const THEME_PRESETS = {
        neutral: { hue: 0, tint: 0, vivid: 0 },
        absolutely: { hue: 42, tint: 12, vivid: 52 },
        ocean: { hue: 235, tint: 22, vivid: 72 },
      };

      const ICONS = {
        eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/></svg>',
        box: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>',
        kanban: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M8 7v7"/><path d="M12 7v4"/><path d="M16 7v9"/></svg>',
        notebook: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M2 6h4"/><path d="M2 10h4"/><path d="M2 14h4"/><path d="M2 18h4"/><rect width="16" height="20" x="4" y="2" rx="2"/><path d="M16 2v20"/></svg>',
        terminal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/></svg>',
        compass: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/></svg>',
        layers: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>',
        shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/></svg>',
        activity: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/></svg>',
        code: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>',
        sparkles: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/></svg>',
        reload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/></svg>',
        copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>',
        external: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>',
        plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="M12 5v14"/></svg>',
        x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>',
      };

      function iconSvg(name) {
        if (!name) return ICONS.box;
        const key = String(name).trim().toLowerCase();
        return ICONS[key] || ICONS.box;
      }

      function loadPrefs() {
        const s = cfg.settings || {};
        return {
          mode: s.mode === "light" || s.mode === "dark" ? s.mode : "system",
          theme: s.theme === "absolutely" || s.theme === "ocean" || s.theme === "custom" ? s.theme : "neutral",
          hue: typeof s.hue === "number" ? s.hue : 0,
          tint: typeof s.tint === "number" ? s.tint : 0,
          vivid: typeof s.vivid === "number" ? s.vivid : 0,
          side: s.side === "right" ? "right" : "left",
          motion: s.motion === "reduced" ? "reduced" : "full",
          scale: typeof s.scale === "number" ? s.scale : 1,
        };
      }

      function loadRailOrder() {
        try {
          const parsed = JSON.parse(localStorage.getItem(ORDER_KEY) || "[]");
          return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string") : [];
        } catch {
          return [];
        }
      }

      const prefs = loadPrefs();
      const mediaDark = window.matchMedia("(prefers-color-scheme: dark)");
      let settingsTimer = null;

      function applyPrefs() {
        const root = document.documentElement;
        const isDark = prefs.mode === "dark" || (prefs.mode === "system" && mediaDark.matches);
        root.classList.toggle("dark", isDark);
        root.classList.toggle("light", !isDark);
        root.style.colorScheme = isDark ? "dark" : "light";
        if (prefs.theme === "absolutely") {
          root.setAttribute("data-theme", "absolutely");
        } else {
          root.setAttribute("data-theme", prefs.theme || "neutral");
        }
        root.style.setProperty("--theme-hue", String(prefs.hue));
        root.style.setProperty("--theme-tint", String(prefs.tint));
        root.style.setProperty("--theme-vivid", String(prefs.vivid));
        root.setAttribute("data-side", prefs.side);
        root.setAttribute("data-motion", prefs.motion);
        root.style.setProperty("--scale", String(prefs.scale));
        root.style.fontSize = (prefs.scale * 100) + "%";
      }

      function persistPrefs(immediate = true) {
        applyPrefs();
        const send = () => {
          void api("/__api/settings", {
            method: "PATCH",
            body: JSON.stringify({
              mode: prefs.mode,
              theme: prefs.theme,
              hue: prefs.hue,
              tint: prefs.tint,
              vivid: prefs.vivid,
              side: prefs.side,
              motion: prefs.motion,
              scale: prefs.scale,
            }),
          }).catch(() => {});
        };
        if (settingsTimer) clearTimeout(settingsTimer);
        if (immediate) send();
        else settingsTimer = setTimeout(send, 40);
      }

      mediaDark.addEventListener("change", applyPrefs);
      applyPrefs();

      const state = {
        skills: [],
        pages: [],
        pendingPermissions: [],
        dismissedAlerts: new Set(),
        audit: { events: [], report: null },
        auditFilter: "",
        connected: "connecting",
        showLostBanner: false,
        route: parseRoute(location.pathname),
        lastRootPlace: "skills",
        railOrder: loadRailOrder(),
        unreadPages: new Set(),
        loadingPages: new Set(),
        pageGens: new Map(),
        toasts: [],
        tooltip: null,
        menu: null,
      };
      let lostTimer = null;
      let toastSeq = 0;

      function parseRoute(pathname) {
        if (pathname.startsWith("/pages/")) {
          const pageId = decodeURIComponent(pathname.slice("/pages/".length).split("/")[0] || "");
          if (pageId) return { kind: "page", pageId };
        }
        if (pathname === "/skills") return { kind: "root", place: "skills" };
        if (pathname === "/permissions") return { kind: "root", place: "permissions" };
        if (pathname === "/audit") return { kind: "root", place: "audit" };
        if (pathname === "/settings") return { kind: "root", place: "settings" };
        return { kind: "home" };
      }

      function pathForRoute(r) {
        if (r.kind === "page") return "/pages/" + encodeURIComponent(r.pageId);
        if (r.kind === "root") return "/" + r.place;
        return "/";
      }

      function navigate(path) {
        closeMenu();
        hideTooltip();
        if (location.pathname !== path) {
          history.pushState(null, "", path);
        }
        state.route = parseRoute(path);
        if (state.route.kind === "root") {
          state.lastRootPlace = state.route.place;
        }
        if (state.route.kind === "page") {
          state.unreadPages.delete(state.route.pageId);
        }
        syncTitle();
        render();
        if (state.route.kind === "root" && state.route.place === "audit") void refreshAudit();
        if (state.route.kind === "root" && state.route.place === "permissions") void refreshPermissions();
      }

      function syncTitle() {
        if (state.route.kind === "page") {
          const p = state.pages.find((x) => x.pageId === state.route.pageId);
          document.title = p ? p.skill + " · " + cfg.projectName : state.route.pageId + " · babavoss";
        } else if (state.route.kind === "root") {
          document.title = state.route.place + " · " + cfg.projectName;
        } else {
          document.title = cfg.projectName + " · babavoss";
        }
      }

      window.addEventListener("popstate", () => {
        state.route = parseRoute(location.pathname);
        if (state.route.kind === "page") state.unreadPages.delete(state.route.pageId);
        syncTitle();
        render();
      });

      function pushToast(text) {
        toastSeq += 1;
        const id = toastSeq;
        state.toasts.push({ id, text });
        renderToasts();
        setTimeout(() => {
          state.toasts = state.toasts.filter((t) => t.id !== id);
          renderToasts();
        }, 2600);
      }

      async function api(path, init = {}) {
        const headers = new Headers(init.headers || {});
        headers.set("authorization", "Bearer " + cfg.token);
        if (init.body && !headers.has("content-type")) {
          headers.set("content-type", "application/json");
        }
        const res = await fetch(path, { ...init, headers });
        return res.json();
      }

      async function refreshCore() {
        try {
          const [skillsRes, pagesRes, permsRes] = await Promise.all([
            api("/__api/skills"),
            api("/__api/pages?all=1&peek=1"),
            api("/__api/permissions"),
          ]);
          const nextPages = pagesRes.pages || [];
          for (const p of nextPages) {
            const prevGen = state.pageGens.get(p.pageId);
            if (prevGen !== undefined && p.gen > prevGen) {
              const isFocused = state.route.kind === "page" && state.route.pageId === p.pageId;
              if (!isFocused && p.runtime !== "closed") {
                state.unreadPages.add(p.pageId);
              }
            }
            state.pageGens.set(p.pageId, p.gen);
          }
          state.skills = skillsRes.skills || [];
          state.pages = nextPages;
          state.pendingPermissions = permsRes.pending || [];
          syncTitle();
          render();
        } catch {}
      }

      async function refreshPermissions() {
        try {
          const permsRes = await api("/__api/permissions");
          state.skills = permsRes.skills || state.skills;
          state.pendingPermissions = permsRes.pending || [];
          render();
        } catch {}
      }

      async function refreshAudit() {
        try {
          const q = state.auditFilter ? "?pageId=" + encodeURIComponent(state.auditFilter) : "";
          const res = await api("/__api/audit" + q);
          state.audit = { events: res.events || [], report: res.report || null };
          render();
        } catch {}
      }

      async function openSkillPage(skill, opts = {}) {
        const res = await api("/__api/open", {
          method: "POST",
          body: JSON.stringify({
            skill,
            ...(opts.pageId ? { pageId: opts.pageId } : {}),
            ...(opts.headless ? { headless: true } : {}),
          }),
        });
        if (res.error) {
          pushToast(res.error.message || "Failed to open page");
          return;
        }
        await refreshCore();
        if (opts.headless) {
          pushToast("Opened headless " + res.pageId + " (" + res.skill + ")");
        } else {
          state.loadingPages.add(res.pageId);
          navigate("/pages/" + encodeURIComponent(res.pageId));
        }
      }

      async function closePage(pageId) {
        const activePages = orderedRailEntries().filter((e) => e.kind === "page");
        const idx = activePages.findIndex((e) => e.pageId === pageId);
        const successor = idx >= 0 ? (activePages[idx + 1] || activePages[idx - 1]) : null;
        await api("/__api/close", {
          method: "POST",
          body: JSON.stringify({ pageId }),
        });
        state.unreadPages.delete(pageId);
        state.loadingPages.delete(pageId);
        removeWarmFrame(pageId);
        await refreshCore();
        if (state.route.kind === "page" && state.route.pageId === pageId) {
          navigate(successor ? "/pages/" + encodeURIComponent(successor.pageId) : "/");
        }
      }

      async function reloadPage(pageId) {
        state.loadingPages.add(pageId);
        renderLoadingLine();
        const res = await api("/__api/reload", {
          method: "POST",
          body: JSON.stringify({ pageId }),
        });
        if (res.error) {
          state.loadingPages.delete(pageId);
          renderLoadingLine();
          pushToast(res.error.message);
        } else {
          pushToast("Reloaded " + res.skill + " (" + pageId + ")");
        }
      }

      async function permitSkill(skill) {
        const res = await api("/__api/permit", {
          method: "POST",
          body: JSON.stringify({ skill }),
        });
        if (res.error) pushToast(res.error.message);
        else pushToast("Approved capabilities for " + skill);
        await refreshPermissions();
      }

      async function revokeSkill(skill) {
        await api("/__api/revoke", {
          method: "POST",
          body: JSON.stringify({ skill }),
        });
        pushToast("Revoked grants for " + skill);
        await refreshPermissions();
      }

      function esc(str) {
        return String(str ?? "")
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;");
      }

      function shortSha(sha) {
        return sha && sha.length > 14 ? sha.slice(0, 14) : (sha || "");
      }

      function skillByName(name) {
        return state.skills.find((s) => s.name === name);
      }

      function orderedRailEntries() {
        const activePages = state.pages.filter((p) => p.runtime !== "closed");
        const openSkillNames = new Set(activePages.map((p) => p.skill));
        const items = [];
        for (const p of activePages) {
          const sk = skillByName(p.skill);
          items.push({
            id: "page:" + p.pageId,
            kind: "page",
            pageId: p.pageId,
            skill: p.skill,
            label: p.skill,
            icon: sk ? sk.icon : undefined,
            runtime: p.runtime,
            gen: p.gen,
            url: p.url,
            unopened: false,
          });
        }
        for (const s of state.skills) {
          if (!openSkillNames.has(s.name)) {
            items.push({
              id: "skill:" + s.name,
              kind: "skill",
              skill: s.name,
              label: s.name,
              icon: s.icon,
              unopened: true,
            });
          }
        }
        const orderIndex = new Map(state.railOrder.map((id, i) => [id, i]));
        items.sort((a, b) => {
          const ai = orderIndex.has(a.id) ? orderIndex.get(a.id) : 10000;
          const bi = orderIndex.has(b.id) ? orderIndex.get(b.id) : 10000;
          if (ai !== bi) return ai - bi;
          if (a.unopened !== b.unopened) return a.unopened ? 1 : -1;
          return a.label.localeCompare(b.label);
        });
        return items;
      }

      function saveRailOrder(ids) {
        state.railOrder = ids;
        try { localStorage.setItem(ORDER_KEY, JSON.stringify(ids)); } catch {}
      }

      /* Warm GPU-stacked iframe panels map (pageId -> HTMLElement) */
      const warmPanels = new Map();

      function ensureStageShell() {
        const app = document.getElementById("app");
        app.classList.toggle("side-right", prefs.side === "right");
        if (app.querySelector(".rail") && app.querySelector(".stage")) return;
        app.innerHTML =
          '<nav class="rail" aria-label="Tabs">'
          + '<div class="rail-list" role="tablist" aria-label="Babas" aria-orientation="vertical"></div>'
          + '</nav>'
          + '<main class="stage">'
          + '<div class="loading-line" style="display:none"><span></span></div>'
          + '<div class="overlay"></div>'
          + '<section class="tab-panel" data-panel="home"></section>'
          + '<section class="tab-panel" data-panel="root"></section>'
          + '</main>'
          + '<div class="toasts"></div>';

        const list = app.querySelector(".rail-list");
        bindRailDragAndKeys(list);
      }

      function removeWarmFrame(pageId) {
        const el = warmPanels.get(pageId);
        if (el) {
          el.remove();
          warmPanels.delete(pageId);
        }
      }

      function syncWarmFrames() {
        const stage = document.querySelector(".stage");
        if (!stage) return;
        const activeIds = new Set(state.pages.filter((p) => p.runtime !== "closed").map((p) => p.pageId));
        for (const [pid] of warmPanels) {
          if (!activeIds.has(pid) && !(state.route.kind === "page" && state.route.pageId === pid)) {
            removeWarmFrame(pid);
          }
        }
        if (state.route.kind === "page") {
          const page = state.pages.find((p) => p.pageId === state.route.pageId);
          if (page && !warmPanels.has(page.pageId)) {
            const panel = document.createElement("section");
            panel.className = "tab-panel visible";
            panel.setAttribute("role", "tabpanel");
            panel.dataset.panel = "page:" + page.pageId;
            const iframe = document.createElement("iframe");
            iframe.className = "page-iframe";
            iframe.setAttribute("data-page-frame", page.pageId);
            iframe.src = page.url;
            state.loadingPages.add(page.pageId);
            iframe.addEventListener("load", () => {
              state.loadingPages.delete(page.pageId);
              renderLoadingLine();
            });
            panel.appendChild(iframe);
            stage.appendChild(panel);
            warmPanels.set(page.pageId, panel);
          }
        }
        const homePanel = stage.querySelector('[data-panel="home"]');
        const rootPanel = stage.querySelector('[data-panel="root"]');
        const isHome = state.route.kind === "home";
        const isRoot = state.route.kind === "root";
        homePanel.className = "tab-panel " + (isHome ? "visible" : "hidden");
        homePanel.inert = !isHome;
        rootPanel.className = "tab-panel " + (isRoot ? "visible" : "hidden");
        rootPanel.inert = !isRoot;

        for (const [pid, panel] of warmPanels) {
          const visible = state.route.kind === "page" && state.route.pageId === pid;
          panel.className = "tab-panel " + (visible ? "visible" : "hidden");
          panel.inert = !visible;
        }
      }

      function renderLoadingLine() {
        const line = document.querySelector(".loading-line");
        if (!line) return;
        const activeLoading = state.route.kind === "page" && state.loadingPages.has(state.route.pageId);
        line.style.display = activeLoading ? "block" : "none";
      }

      function renderOverlay() {
        const el = document.querySelector(".overlay");
        if (!el) return;
        const pieces = [];
        if (state.showLostBanner) {
          pieces.push('<div class="alert-pill"><strong>Reconnecting</strong><span class="muted">Waiting for BabaShell daemon…</span></div>');
        }
        for (const a of state.pendingPermissions) {
          const key = a.skill + ":" + a.capability;
          if (state.dismissedAlerts.has(key)) continue;
          pieces.push(
            '<div class="alert-pill warn">'
            + '<span><strong>' + esc(a.skill) + '</strong> requested <code class="mono">' + esc(a.capability) + '</code></span>'
            + '<button class="btn primary" data-approve-skill="' + esc(a.skill) + '">Approve</button>'
            + '<button class="btn ghost" data-dismiss-alert="' + esc(key) + '">Dismiss</button>'
            + '</div>'
          );
        }
        el.innerHTML = pieces.join("");
        el.querySelectorAll("[data-approve-skill]").forEach((btn) => {
          btn.onclick = () => void permitSkill(btn.getAttribute("data-approve-skill"));
        });
        el.querySelectorAll("[data-dismiss-alert]").forEach((btn) => {
          btn.onclick = () => {
            state.dismissedAlerts.add(btn.getAttribute("data-dismiss-alert"));
            renderOverlay();
          };
        });
      }

      function renderToasts() {
        const el = document.querySelector(".toasts");
        if (!el) return;
        el.innerHTML = state.toasts.map((t) => '<div class="toast-item">' + esc(t.text) + '</div>').join("");
      }

      function renderRail() {
        const list = document.querySelector(".rail-list");
        if (!list) return;
        const entries = orderedRailEntries();
        const rootActive = state.route.kind === "root";
        const hasPending = state.pendingPermissions.length > 0;

        let html =
          '<div class="rail-pill-wrap" data-rail-pill="root" data-rail-pinned="true">'
          + '<button type="button" role="tab" class="rail-pill" data-rail-id="root" data-active="' + (rootActive ? "true" : "false") + '"'
          + ' data-tip="babavoss · Skills, Permissions, Audit & Settings" aria-label="babavoss" aria-selected="' + (rootActive ? "true" : "false") + '">'
          + ICONS.eye
          + '</button>'
          + (hasPending ? '<span class="rail-mark-box"><span class="rail-mark alert pulse"></span></span>' : "")
          + '</div>'
          + '<div class="rail-sep"></div>';

        for (const item of entries) {
          const active = item.kind === "page" && state.route.kind === "page" && state.route.pageId === item.pageId;
          const unread = item.kind === "page" && state.unreadPages.has(item.pageId);
          const isHeadless = item.kind === "page" && item.runtime === "headless";
          const tip = item.kind === "page"
            ? item.label + " · " + item.pageId + " · " + (isHeadless ? "headless · " : "") + "gen " + item.gen
            : item.label + " · Not open";

          let markHtml = "";
          if (isHeadless) {
            markHtml = '<span class="rail-mark-box"><span class="rail-mark headless"></span></span>';
          } else if (unread) {
            markHtml = '<span class="rail-mark-box"><span class="rail-mark unread"></span></span>';
          }

          html +=
            '<div class="rail-pill-wrap" data-rail-pill="' + esc(item.id) + '">'
            + '<button type="button" role="tab" class="rail-pill"'
            + ' data-rail-id="' + esc(item.id) + '"'
            + ' data-kind="' + esc(item.kind) + '"'
            + (item.pageId ? ' data-page-id="' + esc(item.pageId) + '"' : "")
            + ' data-skill="' + esc(item.skill) + '"'
            + ' data-active="' + (active ? "true" : "false") + '"'
            + (item.unopened ? ' data-unopened="true"' : "")
            + ' data-tip="' + esc(tip) + '"'
            + ' aria-label="' + esc(tip) + '"'
            + ' aria-selected="' + (active ? "true" : "false") + '">'
            + iconSvg(item.icon)
            + '</button>'
            + markHtml
            + '</div>';
        }

        list.innerHTML = html;

        list.querySelectorAll(".rail-pill").forEach((btn) => {
          btn.addEventListener("mouseenter", () => showTooltip(btn, btn.getAttribute("data-tip") || ""));
          btn.addEventListener("mouseleave", hideTooltip);
          btn.addEventListener("focus", () => showTooltip(btn, btn.getAttribute("data-tip") || ""));
          btn.addEventListener("blur", hideTooltip);

          btn.addEventListener("click", () => {
            const id = btn.getAttribute("data-rail-id");
            if (id === "root") {
              if (state.route.kind === "root") navigate("/");
              else navigate("/" + state.lastRootPlace);
              return;
            }
            const kind = btn.getAttribute("data-kind");
            if (kind === "page") {
              navigate("/pages/" + encodeURIComponent(btn.getAttribute("data-page-id")));
            } else {
              void openSkillPage(btn.getAttribute("data-skill"));
            }
          });

          btn.addEventListener("mousedown", (e) => {
            if (e.button === 1 && btn.getAttribute("data-kind") === "page") e.preventDefault();
          });
          btn.addEventListener("auxclick", (e) => {
            if (e.button === 1 && btn.getAttribute("data-kind") === "page") {
              e.preventDefault();
              void closePage(btn.getAttribute("data-page-id"));
            }
          });

          btn.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            hideTooltip();
            openContextMenu(e.clientX, e.clientY, btn);
          });
        });
      }

      function showTooltip(anchor, text) {
        if (!text || state.menu) return;
        hideTooltip();
        const rect = anchor.getBoundingClientRect();
        const el = document.createElement("div");
        el.className = "tooltip";
        el.textContent = text;
        el.style.top = (rect.top + rect.height / 2) + "px";
        if (prefs.side === "right") {
          el.style.right = (window.innerWidth - rect.left + 10) + "px";
        } else {
          el.style.left = (rect.right + 10) + "px";
        }
        document.body.appendChild(el);
        state.tooltip = el;
      }

      function hideTooltip() {
        if (state.tooltip) {
          state.tooltip.remove();
          state.tooltip = null;
        }
      }

      function closeMenu() {
        if (state.menu) {
          state.menu.remove();
          state.menu = null;
        }
      }

      function openContextMenu(x, y, btn) {
        closeMenu();
        const id = btn.getAttribute("data-rail-id");
        const kind = btn.getAttribute("data-kind");
        const pageId = btn.getAttribute("data-page-id");
        const skill = btn.getAttribute("data-skill");
        const menu = document.createElement("div");
        menu.className = "ctx-menu";

        if (id === "root") {
          menu.innerHTML =
            '<button class="ctx-item" data-act="nav" data-to="/skills">' + ICONS.layers + 'Skills</button>'
            + '<button class="ctx-item" data-act="nav" data-to="/permissions">' + ICONS.shield + 'Permissions</button>'
            + '<button class="ctx-item" data-act="nav" data-to="/audit">' + ICONS.activity + 'Audit &amp; Diagnostics</button>'
            + '<button class="ctx-item" data-act="nav" data-to="/settings">' + ICONS.sparkles + 'Settings</button>'
            + '<div class="ctx-sep"></div>'
            + '<button class="ctx-item" data-act="nav" data-to="/">Home</button>';
        } else if (kind === "page") {
          const p = state.pages.find((item) => item.pageId === pageId);
          menu.innerHTML =
            '<button class="ctx-item" data-act="copy">' + ICONS.copy + 'Copy pageId (' + esc(pageId) + ')</button>'
            + '<button class="ctx-item" data-act="reload">' + ICONS.reload + 'Reload baba</button>'
            + '<button class="ctx-item" data-act="new-same">' + ICONS.plus + 'New ' + esc(skill) + ' page</button>'
            + (p ? '<a class="ctx-item" href="' + esc(p.url) + '" target="_blank" rel="noopener">' + ICONS.external + 'Pop out</a>' : "")
            + '<div class="ctx-sep"></div>'
            + '<button class="ctx-item danger" data-act="close">' + ICONS.x + 'Close tab</button>';
        } else {
          menu.innerHTML =
            '<button class="ctx-item" data-act="open-browser">' + ICONS.plus + 'Open page</button>'
            + '<button class="ctx-item" data-act="open-headless">' + ICONS.terminal + 'Open headless</button>';
        }

        menu.style.left = Math.min(x, window.innerWidth - 200) + "px";
        menu.style.top = Math.min(y, window.innerHeight - 200) + "px";
        document.body.appendChild(menu);
        state.menu = menu;

        menu.querySelectorAll("[data-act]").forEach((item) => {
          item.onclick = async () => {
            const act = item.getAttribute("data-act");
            closeMenu();
            if (act === "nav") navigate(item.getAttribute("data-to"));
            else if (act === "copy") {
              try { await navigator.clipboard.writeText(pageId); } catch {}
              pushToast("Copied pageId: " + pageId);
            } else if (act === "reload") void reloadPage(pageId);
            else if (act === "new-same") void openSkillPage(skill);
            else if (act === "close") void closePage(pageId);
            else if (act === "open-browser") void openSkillPage(skill);
            else if (act === "open-headless") void openSkillPage(skill, { headless: true });
          };
        });
      }

      document.addEventListener("pointerdown", (e) => {
        if (state.menu && !state.menu.contains(e.target)) closeMenu();
      });
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") closeMenu();
        if (e.altKey && (e.key === "]" || e.key === "[")) {
          const openPages = orderedRailEntries().filter((x) => x.kind === "page");
          if (openPages.length === 0) return;
          e.preventDefault();
          const curIdx = state.route.kind === "page"
            ? openPages.findIndex((x) => x.pageId === state.route.pageId)
            : -1;
          const step = e.key === "]" ? 1 : -1;
          const next = openPages[(((curIdx < 0 ? 0 : curIdx + step) % openPages.length) + openPages.length) % openPages.length];
          if (next) navigate("/pages/" + encodeURIComponent(next.pageId));
        }
      });

      function bindRailDragAndKeys(list) {
        let swallowClick = false;
        list.addEventListener("click", (e) => {
          if (!swallowClick) return;
          e.stopPropagation();
          e.preventDefault();
        }, true);

        list.addEventListener("keydown", (e) => {
          const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : e.key === "Home" ? "first" : e.key === "End" ? "last" : null;
          if (!step) return;
          const buttons = [...list.querySelectorAll('[role="tab"]')];
          const idx = buttons.indexOf(document.activeElement);
          if (buttons.length === 0) return;
          e.preventDefault();
          const nextIdx = step === "first" ? 0 : step === "last" ? buttons.length - 1 : (((idx < 0 ? 0 : idx + step) % buttons.length) + buttons.length) % buttons.length;
          const target = buttons[nextIdx];
          if (!target) return;
          target.focus();
          if (target.getAttribute("data-unopened") !== "true") target.click();
        });

        list.addEventListener("pointerdown", (event) => {
          if (event.button !== 0 || !event.isPrimary || event.pointerType === "touch") return;
          const pillWrap = event.target.closest("[data-rail-pill]");
          if (!pillWrap || pillWrap.dataset.railPinned === "true") return;
          const id = pillWrap.dataset.railPill;
          const wraps = [...list.querySelectorAll("[data-rail-pill]:not([data-rail-pinned])")];
          const ids = wraps.map((w) => w.dataset.railPill);
          const from = ids.indexOf(id);
          if (from < 0 || wraps.length < 2) return;

          const rects = wraps.map((w) => w.getBoundingClientRect());
          const own = rects[from];
          const height = own.bottom - own.top;
          const gap = rects[from + 1] ? rects[from + 1].top - own.bottom : rects[from - 1] ? own.top - rects[from - 1].bottom : 4;
          const spanTop = rects[0].top;
          const spanBottom = rects[rects.length - 1].bottom;
          let live = false;
          let cancelled = false;
          let to = from;

          const move = (e) => {
            if (e.pointerId !== event.pointerId || cancelled) return;
            if (!live) {
              if (Math.abs(e.clientY - event.clientY) < 4) return;
              live = true;
              hideTooltip();
              list.classList.add("dragging");
              pillWrap.classList.add("lifted");
              try { list.setPointerCapture(e.pointerId); } catch {}
            }
            const dy = Math.max(spanTop - own.top, Math.min(spanBottom - own.bottom, e.clientY - event.clientY));
            const top = own.top + dy;
            const bottom = own.bottom + dy;
            to = from;
            wraps.forEach((w, i) => {
              let shift = 0;
              if (i === from) {
                shift = dy;
              } else if (i > from && bottom > (rects[i].top + rects[i].bottom) / 2) {
                shift = -(height + gap);
                to += 1;
              } else if (i < from && top < (rects[i].top + rects[i].bottom) / 2) {
                shift = height + gap;
                to -= 1;
              }
              w.style.transform = shift ? "translateY(" + shift + "px)" : "";
              w.style.transition = i === from || prefs.motion === "reduced" ? "" : "transform 150ms ease";
            });
          };

          const finish = (drop) => {
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
            window.removeEventListener("pointercancel", lose);
            window.removeEventListener("keydown", onKey);
            list.classList.remove("dragging");
            pillWrap.classList.remove("lifted");
            wraps.forEach((w) => { w.style.transform = ""; w.style.transition = ""; });
            if (live) {
              swallowClick = true;
              setTimeout(() => { swallowClick = false; }, 0);
            }
            if (drop && live && !cancelled && to !== from) {
              const nextOrder = ids.filter((x) => x !== id);
              nextOrder.splice(Math.max(0, Math.min(to, nextOrder.length)), 0, id);
              saveRailOrder(nextOrder);
              renderRail();
            }
          };

          const up = (e) => e.pointerId === event.pointerId && finish(true);
          const lose = () => finish(false);
          const onKey = (e) => {
            if (e.key === "Escape" && live) {
              cancelled = true;
              finish(false);
            }
          };

          window.addEventListener("pointermove", move);
          window.addEventListener("pointerup", up);
          window.addEventListener("pointercancel", lose);
          window.addEventListener("keydown", onKey);
        });
      }

      function renderHomePanel() {
        const panel = document.querySelector('[data-panel="home"]');
        if (!panel) return;
        const closedSaved = state.pages.filter((p) => p.runtime === "closed" && p.hasSave);
        const recentHtml = closedSaved.length === 0
          ? ""
          : '<div class="recent-chips">'
            + closedSaved.slice(0, 6).map((p) => (
                '<button class="btn" data-resume-skill="' + esc(p.skill) + '" data-resume-id="' + esc(p.pageId) + '">'
                + esc(p.skill) + ' <span class="mono muted">' + esc(p.pageId) + '</span>'
                + '</button>'
              )).join("")
            + '</div>';

        panel.innerHTML =
          '<section aria-label="Home" class="home-wrap">'
          + '<div class="home-center">'
          + '<p class="home-prompt">' + (state.skills.length === 0
              ? 'No babas discovered yet in this workspace.'
              : 'Pick a baba on the rail, or ask the agent to open one.') + '</p>'
          + recentHtml
          + '</div>'
          + '<footer class="foot">'
          + '<span>babavoss ' + esc(cfg.version) + '</span>'
          + '<button type="button" class="foot-btn" id="foot-copy">' + esc(cfg.projectName) + '</button>'
          + '<span class="mono">:' + cfg.port + '</span>'
          + '</footer>'
          + '</section>';

        panel.querySelectorAll("[data-resume-id]").forEach((btn) => {
          btn.onclick = () => void openSkillPage(btn.getAttribute("data-resume-skill"), { pageId: btn.getAttribute("data-resume-id") });
        });
        const copyBtn = panel.querySelector("#foot-copy");
        if (copyBtn) {
          copyBtn.onclick = async () => {
            try { await navigator.clipboard.writeText(cfg.projectDir); } catch {}
            copyBtn.textContent = "Copied path";
            setTimeout(() => { copyBtn.textContent = cfg.projectName; }, 1400);
          };
        }
      }

      function renderRootPanel() {
        const panel = document.querySelector('[data-panel="root"]');
        if (!panel || state.route.kind !== "root") return;
        const place = state.route.place;
        const pendingCount = state.pendingPermissions.length;

        let bodyHtml = "";

        if (place === "skills") {
          const cards = state.skills.map((s) => {
            const caps = Object.keys(s.capabilities || {});
            const openCount = state.pages.filter((p) => p.skill === s.name && p.runtime !== "closed").length;
            return '<div class="card">'
              + '<div class="card-row">'
              + '<span class="card-name">' + iconSvg(s.icon) + esc(s.name) + '</span>'
              + '<span class="badge">' + (s.hasUi ? "visual" : "script") + ' · ' + esc(s.mode) + '</span>'
              + '</div>'
              + '<div class="card-desc">' + esc(s.description) + '</div>'
              + '<div class="card-meta">sha ' + esc(shortSha(s.bundleSha256)) + ' · caps: ' + (caps.length ? esc(caps.join(", ")) : "none") + ' · open: ' + openCount + '</div>'
              + '<div class="card-actions">'
              + '<button class="btn primary" data-launch="' + esc(s.name) + '">Open page</button>'
              + '<button class="btn" data-launch-headless="' + esc(s.name) + '">Headless</button>'
              + '</div></div>';
          }).join("");

          const closedSaved = state.pages.filter((p) => p.runtime === "closed" && p.hasSave);
          const recentSection = closedSaved.length === 0 ? "" : (
            '<div><div class="sub-label">Recent (Auto-Checkpointed)</div><div class="table-wrap"><table><thead><tr><th>Page</th><th>Skill</th><th>Gen</th><th>Saved</th><th></th></tr></thead><tbody>'
            + closedSaved.map((p) => (
                '<tr><td class="mono">' + esc(p.pageId) + '</td><td>' + esc(p.skill) + '</td><td class="mono">' + p.gen + '</td><td class="mono muted">' + esc(p.updatedAt.slice(0, 19).replace("T", " ")) + '</td>'
                + '<td style="text-align:right"><button class="btn" data-resume-skill="' + esc(p.skill) + '" data-resume-id="' + esc(p.pageId) + '">Resume</button></td></tr>'
              )).join("")
            + '</tbody></table></div></div>'
          );

          bodyHtml =
            '<div class="section-head"><h1>Skills</h1><p>Every skill runs sandboxed at <code class="mono">&lt;skill&gt;.&lt;pageId&gt;.localhost:' + cfg.port + '</code> with live code reload and per-page checkpoints.</p></div>'
            + '<div class="grid-cards">' + (cards || '<p class="muted">No skills discovered.</p>') + '</div>'
            + recentSection;
        } else if (place === "permissions") {
          const pendingHtml = state.pendingPermissions.map((a) => (
            '<div class="card" style="border-color:color-mix(in oklch, var(--warning) 50%, var(--border))">'
            + '<div class="card-row"><span><strong>' + esc(a.skill) + '</strong> requested <code class="mono">' + esc(a.capability) + '</code> on <code class="mono">' + esc(a.target) + '</code></span>'
            + '<button class="btn primary" data-permit="' + esc(a.skill) + '">Approve</button></div>'
            + '<div class="card-desc">' + esc(a.reason) + '</div></div>'
          )).join("");

          const rows = state.skills.map((s) => {
            const caps = Object.keys(s.capabilities || {});
            const badgeCls = s.grantStatus === "granted" ? "ok" : s.grantStatus === "stale" ? "warn" : "";
            return '<tr>'
              + '<td><strong>' + esc(s.name) + '</strong><div class="card-meta">' + esc(s.mode) + ' · ' + esc(shortSha(s.bundleSha256)) + '</div></td>'
              + '<td class="mono">' + (caps.length ? esc(caps.join(", ")) : '<span class="muted">none</span>') + '</td>'
              + '<td><span class="badge ' + badgeCls + '">' + esc(s.grantStatus) + '</span></td>'
              + '<td style="text-align:right;white-space:nowrap">'
              + (caps.length ? '<button class="btn primary" data-permit="' + esc(s.name) + '">Approve</button> ' : "")
              + (s.grantStatus !== "none" ? '<button class="btn danger" data-revoke="' + esc(s.name) + '">Revoke</button>' : "")
              + '</td></tr>';
          }).join("");

          bodyHtml =
            '<div class="section-head"><h1>Permissions</h1><p>Human-only OS and network capability grants pinned to bundle SHA-256. Agents cannot approve grants.</p></div>'
            + pendingHtml
            + '<div class="table-wrap"><table><thead><tr><th>Skill</th><th>Declared Capabilities</th><th>Status</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div>';
        } else if (place === "audit") {
          const findings = (state.audit.report && state.audit.report.findings) || [];
          const findingsHtml = findings.length === 0
            ? '<div class="card"><div class="card-row"><span class="badge ok">clean</span><span class="card-desc">No diagnostic anomalies detected.</span></div></div>'
            : findings.map((f) => (
                '<div class="card"><div class="card-row"><span><span class="badge ' + (f.severity === "error" ? "danger" : "warn") + '">' + esc(f.severity) + '</span> <strong>' + esc(f.skill) + '</strong> · ' + esc(f.kind) + '</span></div><div class="card-desc">' + esc(f.message) + '</div></div>'
              )).join("");

          const rows = state.audit.events.slice(-80).reverse().map((ev) => {
            let detail = "";
            if (ev.kind === "view") detail = ev.route + " gen=" + ev.gen + " (" + ev.viewBytes + "B, " + ev.latencyMs + "ms)";
            else if (ev.kind === "act") detail = ev.handle + " → " + ev.status + " (g" + ev.genBefore + "→g" + ev.genAfter + ")";
            else if (ev.kind === "syscall") detail = ev.capability + " [" + ev.decision + "] " + ev.target + (ev.reason ? " (" + ev.reason + ")" : "");
            else if (ev.kind === "page") detail = ev.from + " → " + ev.to + " (" + ev.reason + ")";
            return '<tr><td class="mono muted">' + esc(ev.ts.slice(11, 19)) + '</td><td class="mono">' + esc(ev.pageId) + '</td><td>' + esc(ev.skill) + '</td><td><span class="badge">' + esc(ev.kind) + '</span></td><td class="mono">' + esc(detail) + '</td></tr>';
          }).join("");

          bodyHtml =
            '<div class="card-row"><div class="section-head"><h1>Audit &amp; Diagnostics</h1><p>Append-only trace of views, actions, reloads, and host syscalls across all pages.</p></div>'
            + '<div style="display:flex;gap:6px"><input class="input mono" id="audit-filter" placeholder="Filter pageId…" value="' + esc(state.auditFilter) + '" /><button class="btn" id="audit-refresh">Refresh</button></div></div>'
            + findingsHtml
            + '<div class="table-wrap"><table><thead><tr><th>Time</th><th>Page</th><th>Skill</th><th>Kind</th><th>Detail</th></tr></thead><tbody>'
            + (rows || '<tr><td colspan="5" class="muted">No audit events recorded yet.</td></tr>')
            + '</tbody></table></div>';
        } else {
          // /settings matching main's appearance & rail conventions
          bodyHtml =
            '<div class="section-head"><h1>Settings</h1><p>Appearance, theme tokens, and layout conventions synced live to BabaShell and every open baba page.</p></div>'
            + '<div class="table-wrap">'
            + '<div class="setting-row"><div><div class="setting-title">Appearance</div><div class="setting-desc">Light, dark, or follow system preference.</div></div>'
            + '<div class="seg-group">'
            + ["system", "light", "dark"].map((m) => '<button class="seg-btn ' + (prefs.mode === m ? "active" : "") + '" data-pref-mode="' + m + '">' + m[0].toUpperCase() + m.slice(1) + '</button>').join("")
            + '</div></div>'
            + '<div class="setting-row"><div><div class="setting-title">Theme</div><div class="setting-desc">Neutral monochrome, warm Absolutely, or Ocean blue.</div></div>'
            + '<div class="seg-group">'
            + [["neutral", "Neutral"], ["absolutely", "Absolutely"], ["ocean", "Ocean"]].map(([t, label]) => '<button class="seg-btn ' + (prefs.theme === t ? "active" : "") + '" data-pref-theme="' + t + '">' + label + '</button>').join("")
            + '</div></div>'
            + '<div class="setting-row"><div><div class="setting-title">Accent &amp; Tint</div><div class="setting-desc">OKLCH hue, surface tint, and accent vividness derived across all tokens.</div></div>'
            + '<div style="display:flex;gap:14px;flex-wrap:wrap">'
            + '<label class="slider-row">Hue <input type="range" min="0" max="360" value="' + prefs.hue + '" id="pref-hue" /><span>' + prefs.hue + '°</span></label>'
            + '<label class="slider-row">Tint <input type="range" min="0" max="100" value="' + prefs.tint + '" id="pref-tint" /><span>' + prefs.tint + '</span></label>'
            + '<label class="slider-row">Vivid <input type="range" min="0" max="100" value="' + prefs.vivid + '" id="pref-vivid" /><span>' + prefs.vivid + '</span></label>'
            + '</div></div>'
            + '<div class="setting-row"><div><div class="setting-title">Rail &amp; sidebar side</div><div class="setting-desc">Sets the rail edge and propagates <code class="mono">:root[data-side]</code> to every baba.</div></div>'
            + '<div class="seg-group">'
            + ["left", "right"].map((s) => '<button class="seg-btn ' + (prefs.side === s ? "active" : "") + '" data-pref-side="' + s + '">' + s[0].toUpperCase() + s.slice(1) + '</button>').join("")
            + '</div></div>'
            + '<div class="setting-row"><div><div class="setting-title">Scale</div><div class="setting-desc">Rem root scale applied across BabaShell and kit pages.</div></div>'
            + '<div class="seg-group">'
            + [[0.9, "90%"], [1, "100%"], [1.1, "110%"]].map(([sc, label]) => '<button class="seg-btn ' + (Math.abs(prefs.scale - sc) < 0.02 ? "active" : "") + '" data-pref-scale="' + sc + '">' + label + '</button>').join("")
            + '</div></div>'
            + '<div class="setting-row"><div><div class="setting-title">Motion</div><div class="setting-desc">Reduce animations and loading shimmer across all pages.</div></div>'
            + '<div class="seg-group">'
            + [["full", "Standard"], ["reduced", "Reduced"]].map(([m, label]) => '<button class="seg-btn ' + (prefs.motion === m ? "active" : "") + '" data-pref-motion="' + m + '">' + label + '</button>').join("")
            + '</div></div>'
            + '</div>';
        }

        panel.innerHTML =
          '<div class="root-wrap">'
          + '<header class="root-bar">'
          + '<nav class="root-tabs" aria-label="BabaShell places">'
          + '<button class="root-tab ' + (place === "skills" ? "active" : "") + '" data-nav="/skills">Skills</button>'
          + '<button class="root-tab ' + (place === "permissions" ? "active" : "") + '" data-nav="/permissions">Permissions' + (pendingCount > 0 ? ' <span class="badge danger">' + pendingCount + '</span>' : "") + '</button>'
          + '<button class="root-tab ' + (place === "audit" ? "active" : "") + '" data-nav="/audit">Audit</button>'
          + '<button class="root-tab ' + (place === "settings" ? "active" : "") + '" data-nav="/settings">Settings</button>'
          + '</nav>'
          + '<span class="card-meta">' + esc(cfg.projectName) + ' · :' + cfg.port + '</span>'
          + '</header>'
          + '<div class="root-body">' + bodyHtml + '</div>'
          + '</div>';

        panel.querySelectorAll("[data-nav]").forEach((el) => {
          el.onclick = () => navigate(el.getAttribute("data-nav"));
        });
        panel.querySelectorAll("[data-launch]").forEach((el) => {
          el.onclick = () => void openSkillPage(el.getAttribute("data-launch"));
        });
        panel.querySelectorAll("[data-launch-headless]").forEach((el) => {
          el.onclick = () => void openSkillPage(el.getAttribute("data-launch-headless"), { headless: true });
        });
        panel.querySelectorAll("[data-resume-id]").forEach((el) => {
          el.onclick = () => void openSkillPage(el.getAttribute("data-resume-skill"), { pageId: el.getAttribute("data-resume-id") });
        });
        panel.querySelectorAll("[data-permit]").forEach((el) => {
          el.onclick = () => void permitSkill(el.getAttribute("data-permit"));
        });
        panel.querySelectorAll("[data-revoke]").forEach((el) => {
          el.onclick = () => void revokeSkill(el.getAttribute("data-revoke"));
        });
        const auditFilter = panel.querySelector("#audit-filter");
        if (auditFilter) {
          auditFilter.onchange = () => {
            state.auditFilter = auditFilter.value.trim();
            void refreshAudit();
          };
        }
        const auditRefresh = panel.querySelector("#audit-refresh");
        if (auditRefresh) auditRefresh.onclick = () => void refreshAudit();

        panel.querySelectorAll("[data-pref-mode]").forEach((b) => {
          b.onclick = () => { prefs.mode = b.getAttribute("data-pref-mode"); persistPrefs(true); renderRootPanel(); };
        });
        panel.querySelectorAll("[data-pref-theme]").forEach((b) => {
          b.onclick = () => {
            const nextTheme = b.getAttribute("data-pref-theme");
            prefs.theme = nextTheme;
            const preset = THEME_PRESETS[nextTheme];
            if (preset) {
              prefs.hue = preset.hue;
              prefs.tint = preset.tint;
              prefs.vivid = preset.vivid;
            }
            persistPrefs(true);
            renderRootPanel();
          };
        });
        panel.querySelectorAll("[data-pref-side]").forEach((b) => {
          b.onclick = () => { prefs.side = b.getAttribute("data-pref-side"); persistPrefs(true); render(); };
        });
        panel.querySelectorAll("[data-pref-scale]").forEach((b) => {
          b.onclick = () => { prefs.scale = Number(b.getAttribute("data-pref-scale")); persistPrefs(true); renderRootPanel(); };
        });
        panel.querySelectorAll("[data-pref-motion]").forEach((b) => {
          b.onclick = () => { prefs.motion = b.getAttribute("data-pref-motion"); persistPrefs(true); renderRootPanel(); };
        });
        for (const [id, key] of [["pref-hue", "hue"], ["pref-tint", "tint"], ["pref-vivid", "vivid"]]) {
          const slider = panel.querySelector("#" + id);
          if (slider) {
            slider.oninput = () => {
              prefs[key] = Number(slider.value);
              if (prefs.theme === "absolutely") prefs.theme = "custom";
              persistPrefs(false);
              const span = slider.parentElement.querySelector("span");
              if (span) span.textContent = key === "hue" ? prefs[key] + "°" : String(prefs[key]);
            };
          }
        }
      }

      function render() {
        ensureStageShell();
        renderRail();
        syncWarmFrames();
        renderLoadingLine();
        renderOverlay();
        renderHomePanel();
        renderRootPanel();
        renderToasts();
      }

      const es = new EventSource("/__api/events?token=" + encodeURIComponent(cfg.token));
      es.onopen = () => {
        state.connected = "up";
        state.showLostBanner = false;
        if (lostTimer) { clearTimeout(lostTimer); lostTimer = null; }
        renderOverlay();
      };
      es.onerror = () => {
        if (state.connected === "up") {
          state.connected = "lost";
          if (!lostTimer) {
            lostTimer = setTimeout(() => {
              if (state.connected === "lost") {
                state.showLostBanner = true;
                renderOverlay();
              }
            }, 700);
          }
        }
      };
      es.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === "settings_changed" && msg.payload) {
            Object.assign(prefs, msg.payload);
            applyPrefs();
            render();
          } else if (msg.type === "permission_denied" && msg.payload) {
            state.dismissedAlerts.delete(msg.payload.skill + ":" + msg.payload.capability);
            void refreshPermissions();
          } else if (msg.type === "page_reloaded" && msg.payload) {
            state.loadingPages.delete(msg.payload.pageId);
            renderLoadingLine();
            pushToast("Reloaded " + msg.payload.skill + " (" + msg.payload.pageId + ")");
            void refreshCore();
          } else if (msg.type === "audit_event") {
            if (state.route.kind === "root" && state.route.place === "audit") void refreshAudit();
          } else {
            void refreshCore();
          }
        } catch {}
      };

      render();
      void refreshCore().then(() => {
        if (state.route.kind === "root" && state.route.place === "audit") void refreshAudit();
      });
    })();
  </script>
</body>
</html>
`
}
