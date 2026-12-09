// The Design Guide tab (`frame/split` = `sidebar/tree` + `header/bar` + `content/stage` | `content/prose`):
// mirrors the 2-layer composable layout taxonomy (`frame/*`, `content/*`, `sidebar/*`, `toolbar/*`) 1:1.
import { useState, type ComponentType } from "react"
import {
  BookOpenIcon,
  Columns2Icon,
  EyeIcon,
  FileTextIcon,
  FolderTreeIcon,
  FrameIcon,
  LayoutGridIcon,
  LayoutPanelLeftIcon,
  ListIcon,
  SlidersHorizontalIcon,
  SparklesIcon,
  SwatchBookIcon,
  WorkflowIcon,
} from "lucide-react"
import { Content, Frame, Header, Sidebar, useSidebar } from "babavoss/kit/index.ts"
import { useConventions, useLive, useTab } from "babavoss/shell/ui/index.tsx"
import { keyOf, NAMESPACES, RECIPES, type Namespace, type RecipeKey, type RecipePart } from "../src/recipes.ts"
import { ContentGridRecipe, ContentListRecipe, ContentProseRecipe, ContentSplitRecipe, ContentStageRecipe } from "./recipes/content-layouts.tsx"
import { FocusedSheetRecipe } from "./recipes/focused-sheet.tsx"
import { FreeformCanvasRecipe } from "./recipes/freeform-canvas.tsx"
import { SidebarContentRecipe } from "./recipes/sidebar-content.tsx"
import { SidebarInspectorRecipe, SidebarListRecipe, SidebarTreeRecipe, ToolbarFloatingRecipe } from "./recipes/slot-layouts.tsx"

export const icon = <SwatchBookIcon aria-hidden />

const PREVIEWS: Record<RecipeKey, ComponentType> = {
  "frame/split": SidebarContentRecipe,
  "frame/canvas": FreeformCanvasRecipe,
  "frame/sheet": FocusedSheetRecipe,
  "content/prose": ContentProseRecipe,
  "content/list": ContentListRecipe,
  "content/split": ContentSplitRecipe,
  "content/stage": ContentStageRecipe,
  "content/grid": ContentGridRecipe,
  "sidebar/tree": SidebarTreeRecipe,
  "sidebar/inspector": SidebarInspectorRecipe,
  "sidebar/list": SidebarListRecipe,
  "toolbar/floating": ToolbarFloatingRecipe,
}

const ICONS: Record<RecipeKey, ComponentType<{ className?: string }>> = {
  "frame/split": LayoutPanelLeftIcon,
  "frame/canvas": WorkflowIcon,
  "frame/sheet": FileTextIcon,
  "content/prose": FileTextIcon,
  "content/list": ListIcon,
  "content/split": Columns2Icon,
  "content/stage": FrameIcon,
  "content/grid": LayoutGridIcon,
  "sidebar/tree": FolderTreeIcon,
  "sidebar/inspector": SlidersHorizontalIcon,
  "sidebar/list": ListIcon,
  "toolbar/floating": SparklesIcon,
}

type RecipeSummary = {
  at: string
  ns: Namespace
  name: string
  layer: 1 | 2
  symbol: string
  title: string
  summary: string
  fills?: string
  usedIn: string[]
}
type Root = { title: string; recipes: RecipeSummary[] }
type Detail = RecipeSummary & { parts: RecipePart[]; rules: string[] }

export default function Guide() {
  const { view: root } = useLive<Root>("/")
  const { address, route, navigate } = useTab()
  const { side } = useConventions()
  const sidebar = useSidebar("guide", 640)
  const [lens, setLens] = useState<"preview" | "spec">("preview")
  const recipes = root?.recipes ?? []
  const selected = recipes.find((r) => route === r.at) ?? recipes[0]
  const { view: detail } = useLive<Detail>(selected ? selected.at : "/")
  const selectedKey = selected ? (selected.at.slice(1) as RecipeKey) : undefined
  const Preview = selectedKey ? PREVIEWS[selectedKey] : undefined
  const uri = selected ? `${address}${selected.at}` : address

  const tree = (
    <Sidebar.Tree label="Layout taxonomy tree">
      {NAMESPACES.map((ns) => {
        const items = RECIPES.filter((r) => r.ns === ns.id)

        return (
          <Sidebar.Group key={ns.id} label={`${ns.label}/`} storageKey={`guide.ns.${ns.id}`} count={items.length}>
            {items.map((item) => {
              const key = keyOf(item)
              const at = `/${key}`
              const Icon = ICONS[key]

              return (
                <Sidebar.Item
                  key={at}
                  depth={1}
                  label={item.name}
                  active={selected?.at === at}
                  icon={<Icon aria-hidden className="size-glyph shrink-0 opacity-75" />}
                  onClick={() => {
                    navigate(at)
                    sidebar.close()
                  }}
                />
              )
            })}
          </Sidebar.Group>
        )
      })}
    </Sidebar.Tree>
  )

  return (
    <Frame.Split
      containerRef={sidebar.ref}
      narrow={sidebar.narrow}
      open={sidebar.open}
      onToggle={sidebar.toggle}
      onClose={sidebar.close}
      storageKey={sidebar.storageKey}
      side={side}
      defaultSize="22%"
      minSize="16%"
      maxSize="38%"
      sidebarLabel="Layout namespaces"
      sidebarTitle="Guide"
      sidebar={tree}
      headerLabel="Design Guide"
      headerNav={
        <h1 className="min-w-0 truncate px-1 font-mono text-body font-semibold">
          {selected?.title ?? "Design Guide"}
        </h1>
      }
      headerTools={
        <>
          <Header.Segments
            label="Recipe view"
            options={[
              { id: "preview", label: "Interactive preview", icon: <EyeIcon aria-hidden /> },
              { id: "spec", label: "Recipe spec", icon: <BookOpenIcon aria-hidden /> },
            ]}
            value={lens}
            set={setLens}
          />
          <Header.Copy uri={uri} />
        </>
      }
    >
      {lens === "preview" ? (
        Preview ? <Preview /> : null
      ) : (
        <Content.Prose
          title={detail?.title ?? selected?.title}
          aside={detail ? `Layer ${detail.layer} · ${detail.symbol}` : undefined}
          meta={detail?.summary ?? selected?.summary}
        >
          {detail?.fills && (
            <section className="flex flex-col gap-1 border-t pt-3">
              <h2 className="text-meta font-medium text-muted-foreground">Fills slot</h2>
              <p className="font-mono text-meta text-foreground">{detail.fills}</p>
            </section>
          )}
          {detail?.usedIn && detail.usedIn.length > 0 && (
            <section className="flex flex-col gap-1 border-t pt-3">
              <h2 className="text-meta font-medium text-muted-foreground">Used in</h2>
              <p className="text-body text-foreground">{detail.usedIn.join(" · ")}</p>
            </section>
          )}
          {detail?.parts && (
            <section className="flex flex-col gap-1 border-t pt-3">
              <h2 className="pb-1 text-meta font-medium text-muted-foreground">Anatomy</h2>
              <div className="divide-y divide-border/60">
                {detail.parts.map((part) => (
                  <div key={part.name} className="flex flex-col gap-0.5 py-2">
                    <span className="font-mono text-body font-medium text-foreground">{part.name}</span>
                    <span className="text-meta text-muted-foreground">{part.role}</span>
                  </div>
                ))}
              </div>
            </section>
          )}
          {detail?.rules && (
            <section className="flex flex-col gap-1.5 border-t pt-3">
              <h2 className="text-meta font-medium text-muted-foreground">Rules</h2>
              <ul className="flex flex-col gap-1.5 text-body text-foreground">
                {detail.rules.map((rule) => (
                  <li key={rule} className="flex gap-2">
                    <span aria-hidden className="text-muted-foreground">·</span>
                    <span>{rule}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </Content.Prose>
      )}
    </Frame.Split>
  )
}
