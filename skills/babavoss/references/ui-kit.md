# Default UI Kit — Taste, Layouts, shadcn & Tailwind v4

Use the embedded **`babavoss/ui` + `babavoss/styles.css`** kit as the **default UI foundation** for visual babas. It is opt-in, not a prison: custom vendor stacks (Three.js, Canvas, WebGL, Svelte, vanilla DOM) remain first-class — and even custom Canvas/WebGL stages compose cleanly inside `Frame.Canvas`.

---

## 1. Starter Wiring (3 Files)

- `ui/styles.css`:
  ```css
  @import "babavoss/styles.css";
  @source ".";
  ```
- `ui/index.tsx`:
  ```tsx
  import "./styles.css"
  import { Frame, Header, Content, Button, mountBabaUi, useSurface } from "babavoss/ui"

  function Page() {
    // Pass "/ui" when the task serves scoped reads on agent routes; useSurface stays pinned to its route automatically.
    const { view, gen, taskId, offered, act } = useSurface("/ui")
    return (
      <Frame.Sheet headerNav={<Header.Title meta={`${taskId} · gen ${gen}`}>{view?.title ?? "Baba"}</Header.Title>}>
        <Content.Prose>{/* render view.facts, gate controls on offered.has("...") */}</Content.Prose>
      </Frame.Sheet>
    )
  }

  export const mountUi = () => mountBabaUi(Page)
  ```
- **Optional 3-layer Skill Settings (`"settings": true` in `surface.json`):**
  Pass `{ settings: SettingsPage }` to `mountBabaUi(Page, { settings: SettingsPage })`. The Studio header's `Settings` facet renders `SettingsPage` inside a lease-free cross-origin iframe (`?__view=settings`), persisted under `skills.<name>` in the 3-layer `settings*.json` files (`User > Workspace > Local`) and pushed live to open tabs:
  ```tsx
  import { Input, SkillSettingRow, SkillSettingsSheet, useSkillSettings } from "babavoss/ui"

  const DEFAULTS = { defaultBase: "main" } as const
  function SettingsPage() {
    const { snapshot, isProjectScoped, patch, reset } = useSkillSettings({ ...DEFAULTS })
    const [layer, setLayer] = useState<"user" | "project" | "local">(isProjectScoped ? "local" : "user")
    return (
      <SkillSettingsSheet title="Settings" snapshot={snapshot} defaults={DEFAULTS} activeLayer={layer} onActiveLayerChange={setLayer} onReset={reset}>
        <SkillSettingRow settingKey="defaultBase" label="Default base branch">
          {(value, activeLayer) => <Input defaultValue={String(value)} onBlur={(e) => void patch(activeLayer, { defaultBase: e.target.value })} />}
        </SkillSettingRow>
      </SkillSettingsSheet>
    )
  }
  ```
- `surface.ts` (Phase 2 guard):
  ```ts
  if (typeof window !== "undefined" && !window.__SURFACE_HEADLESS) {
    void import("./ui/index.tsx").then(({ mountUi }) => mountUi())
  }
  ```

---

## 2. Single-Subject Tasks & Two-Layer Composable Layouts

Baba Studio acts as a browser: one browser tab hosts one workspace, and its header is a tab strip with one tab per live task (several independent `taskId` tabs per skill, each with an avatar menu for snapshots/reset/close), and the home tab lists that workspace's skills and starts their tasks. Design each skill page to focus on **one subject per tab** (one review, one board, one run, one exploration) without duplicating master-detail sidebars — keep switching minimal (a quiet dropdown when `items.length > 1`, or a calm starter when empty) so each tab feels like a crisp, focused web page.

For structured layouts, pick **one** Level 1 `Frame.*` (or a plain full-height scroll sheet), then fill its slots with Level 2 `Content.*`, `Sidebar.*`, `Header.*`, and `Toolbar.*`:

- **`Frame.Split`**: resizable/hideable sidebar + single `h-bar` header + main content. Pass `id`; omit `side` so it automatically follows Baba Studio's `:root[data-side]` convention; collapses to a drawer below `640px`.
- **`Frame.Canvas`**: edge-to-edge `<Content.Stage>` + top-leading `identity` pill + opaque `bg-popover` collapsible floating `panel` + bottom-center `Toolbar.Floating`. Ideal for spatial boards, graphs, diagrams, and WebGL/Canvas stages.
- **`Frame.Sheet`**: zero sidebar; single `h-bar` header (`headerNav` left, `headerTools` right) + full-height content.

Level 2 building blocks:
- **`Content.*`**: `Prose`, `Markdown`, `List` + `Row`, `Table`, `Split`, `Stage`, `Grid`, `Empty`, `Error`.
- **`Sidebar.*`**: `Tabs`, `Tree` + `Group` + `Item`, `List` + `Item`, `Section` + `Field` + `Scrub`.
- **`Header.*` & `Toolbar.*`**: `Bar`, `Title` (`status`, `meta`, `note`), `Menu`, `Crumb`, `Segments`, `Copy`, `Spacer`; `Toolbar.Floating` (`label` required) + `Toolbar.Divider`.

---

## 3. shadcn/Radix Primitives (`babavoss/ui`)

Import directly from `babavoss/ui` — never hand-roll raw unstyled `<select>`, modals, or tooltips:
- **Inputs & actions:** `Button`, `Input`, `Textarea`, `Select`, `Switch`, `Checkbox`, `Slider`, `Toggle`, `ToggleGroup`, `Segmented` (borderless `bg-well` track + `bg-card` thumb for 2–3 mutually exclusive choices, optional `icon`), `ScrubInput` (supports `"mixed"` state, math expressions, and `onPreview` / `onCommit` / `onCancel` so drags never flood `gen++`).
- **Feedback & structure:** `Badge`, `Alert`, `Empty`, `PropertyRow` (`inspector` 2-col grid / `sheet` layout with a reserved `min-h-5` title track and single-purpose 2px provenance gutter), `ResizablePanelGroup` / `ResizablePanel` / `ResizableHandle`.
- **Overlays:** `Dialog`, `Popover`, `Tooltip`, `ContextMenu`, `DropdownMenu`.

---

## 4. Theme Tokens & Taste Rules (Tailwind v4)

Baba Studio injects the person's persisted OKLCH theme (`Neutral`, `Absolutely`, `Ocean`, or custom `hue`/`tint`/`vivid`, plus `dark`/`light`, `data-side`, `data-motion`, `--scale`) into every page before first paint and pushes live changes over WebSocket (`appearance_push` + `window` event `babastudio:appearance`).

**Never write literal hex/rgb colors, custom fonts, or arbitrary pixel sizes where a token fits:**

| Category | Prescribed Tailwind v4 Classes |
| --- | --- |
| **Surfaces** | `bg-background`, `bg-well`, `bg-stage` (achromatic), `bg-card`, `bg-sidebar`, `bg-popover`, `bg-muted`, `bg-secondary`, `bg-accent`, `bg-selection` |
| **Ink** | `text-foreground`, `text-muted-foreground`, `text-subtle-foreground`, `text-primary`, `text-primary-foreground`, `text-selection-foreground` |
| **Semantic states** | `text-destructive` / `bg-destructive`, `text-success`, `text-warning`, `text-info` |
| **Chrome** | `border-border`, `border-border-subtle`, `border-input`, `ring-ring`, `h-bar`, `h-row`, `rounded-lg`, `stable-gutter` (`scrollbar-gutter: stable`) |
| **Type scale** | `text-badge` (10px), `text-meta` (11px), `text-body` (12px), `text-large` (13px), `text-title` (17px), `text-figure` (26px); `font-mono tabular-nums` for counts/IDs/metrics |
| **Charts & categories** | `chart-1` .. `chart-5` (auto-derived accent ramp), `cat-1` .. `cat-6` (fixed-hue categorical ramp) |
| **Conventions** | `dark:`, `side-left:`, `side-right:`, `motion-safe:`, `motion-reduce:` |

**Custom Canvas / WebGL stages:** Read `getComputedStyle(document.documentElement)` (`--background`, `--sidebar`, `--card`, `--border`, `--foreground`, `--muted-foreground`, `--primary`) and listen to `window.addEventListener("babastudio:appearance", repaint)` so custom renders stay in lockstep when the person adjusts themes in Baba Studio `/settings`.
