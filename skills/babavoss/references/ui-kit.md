# The `babavoss/ui` Kit

Use `babavoss/ui` with `babavoss/styles.css` for a screen unless something else fits better. Your own Canvas, WebGL, or other stack also works inside `Frame.Canvas`.

---

## 1. Start (2 Files)

- `ui/styles.css`:
  ```css
  @import "babavoss/styles.css";
  @source ".";
  ```
- `ui/index.tsx`:
  ```tsx
  import "./styles.css"
  import { Frame, Header, Content, mountBabaUi, useBaba } from "babavoss/ui"

  function Page() {
    const { view, offered, act } = useBaba("/") // or "/ui", if agents read "/" in parts
    return (
      <Frame.Sheet headerNav={<Header.Title>{view?.title ?? ""}</Header.Title>}>
        <Content.Prose>{/* draw view.facts, and show a control only if offered.has("its action") */}</Content.Prose>
      </Frame.Sheet>
    )
  }

  if (typeof window !== "undefined" && !window.__BABA_HEADLESS) {
    mountBabaUi(Page)
  }
  ```
- **Settings of the skill (optional):** set `"settings": true` in `blueprint.json` and call `mountBabaUi(Page, { settings: SettingsPage })`. Studio shows that component in the skill's `Settings`. Values are saved under `skills.<name>` for the person, the home, or this computer only (`User > Home > Local`), and open babas get them at once:
  ```tsx
  import { Input, SkillSettingRow, SkillSettingsSheet, useSkillSettings } from "babavoss/ui"

  const DEFAULTS = { defaultBase: "main" } as const
  function SettingsPage() {
    const { snapshot, isHomeScoped, patch, reset } = useSkillSettings({ ...DEFAULTS })
    const [layer, setLayer] = useState<"user" | "home" | "local">(isHomeScoped ? "local" : "user")
    return (
      <SkillSettingsSheet title="Settings" snapshot={snapshot} defaults={DEFAULTS} activeLayer={layer} onActiveLayerChange={setLayer} onReset={reset}>
        <SkillSettingRow settingKey="defaultBase" label="Default base branch">
          {(value, activeLayer) => <Input defaultValue={String(value)} onBlur={(e) => void patch(activeLayer, { defaultBase: e.target.value })} />}
        </SkillSettingRow>
      </SkillSettingsSheet>
    )
  }
  ```

---

## 2. One Subject, One Frame

Studio already has the list of babas, tabs, and a menu for each. So a screen shows **one subject**: one review, one board, one run. Add no list of babas and no second navigation. If a baba holds several items, a quiet dropdown is enough.

Pick **one** `Frame.*`, or a plain full-height scroll sheet, and fill it with `Content.*`, `Sidebar.*`, `Header.*`, and `Toolbar.*`:

- **`Frame.Split`**: resizable/hideable sidebar + single `h-bar` header + main content. Pass `id`; omit `side` so it follows Studio's `:root[data-side]`; collapses to a drawer below `640px`.
- **`Frame.Canvas`**: edge-to-edge `<Content.Stage>` + top-leading `identity` pill + opaque `bg-popover` collapsible floating `panel` + bottom-center `Toolbar.Floating`. Ideal for spatial boards, graphs, diagrams, and WebGL/Canvas stages.
- **`Frame.Sheet`**: zero sidebar; single `h-bar` header (`headerNav` left, `headerTools` right) + full-height content.

What goes inside:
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

Baba Studio injects the person's persisted OKLCH theme (`Neutral`, `Absolutely`, `Ocean`, or custom `hue`/`tint`/`vivid`, plus `dark`/`light`, `data-side`, `data-motion`, `--scale`) into every page before first paint, and later changes arrive as the `window` event `babastudio:appearance`.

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

**Custom Canvas / WebGL stages:** Read `getComputedStyle(document.documentElement)` (`--background`, `--sidebar`, `--card`, `--border`, `--foreground`, `--muted-foreground`, `--primary`) and listen to `window.addEventListener("babastudio:appearance", repaint)` so your drawing follows when the person changes the theme.
