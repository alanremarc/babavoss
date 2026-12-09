// The Design Guide tab: screen layout recipes in an FS-tree sidebar, with a live interactive preview and concise
// anatomy/rules view for the selected recipe.
import { useState, type ComponentType } from "react"
import { BookOpenIcon, EyeIcon, FileTextIcon, LayoutPanelLeftIcon, SwatchBookIcon, WorkflowIcon } from "lucide-react"
import {
  WorkbenchAddress,
  WorkbenchPage,
  WorkbenchSegments,
  WorkbenchSplit,
  WorkbenchTree,
  WorkbenchTreeGroup,
  WorkbenchTreeItem,
  useSidebar,
} from "babavoss/kit/index.ts"
import { useConventions, useLive, useTab } from "babavoss/shell/ui/index.tsx"
import { RECIPES, type RecipeId, type RecipePart } from "../src/recipes.ts"
import { FocusedSheetRecipe } from "./recipes/focused-sheet.tsx"
import { FreeformCanvasRecipe } from "./recipes/freeform-canvas.tsx"
import { SidebarContentRecipe } from "./recipes/sidebar-content.tsx"

export const icon = <SwatchBookIcon aria-hidden />

const PREVIEWS: Record<RecipeId, ComponentType> = {
  "sidebar-content": SidebarContentRecipe,
  "freeform-canvas": FreeformCanvasRecipe,
  "focused-sheet": FocusedSheetRecipe,
}

const ICONS: Record<RecipeId, ComponentType<{ className?: string }>> = {
  "sidebar-content": LayoutPanelLeftIcon,
  "freeform-canvas": WorkflowIcon,
  "focused-sheet": FileTextIcon,
}

type RecipeSummary = { at: string; group: string; title: string; summary: string; usedIn: string[] }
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
  const groups = [...new Set(RECIPES.map((r) => r.group))]
  const Preview = selected ? PREVIEWS[selected.at.slice(1) as RecipeId] : undefined
  const uri = selected ? `${address}${selected.at}` : address

  const tree = (
    <WorkbenchTree label="Screen recipes tree">
      {groups.map((group) => {
        const items = RECIPES.filter((r) => r.group === group)

        return (
          <WorkbenchTreeGroup key={group} label={group} storageKey={`guide.${group.toLowerCase()}`} count={items.length}>
            {items.map((item) => {
              const at = `/${item.id}`
              const Icon = ICONS[item.id]

              return (
                <WorkbenchTreeItem
                  key={at}
                  depth={1}
                  label={item.title}
                  active={selected?.at === at}
                  icon={<Icon aria-hidden className="size-glyph shrink-0 opacity-75" />}
                  onClick={() => {
                    navigate(at)
                    sidebar.close()
                  }}
                />
              )
            })}
          </WorkbenchTreeGroup>
        )
      })}
    </WorkbenchTree>
  )

  return (
    <WorkbenchSplit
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
      sidebarLabel="Screen recipes"
      sidebarTitle="Guide"
      sidebar={tree}
      headerLabel="Design Guide"
      headerNav={<h1 className="min-w-0 truncate px-1 text-body font-semibold">{selected?.title ?? "Design Guide"}</h1>}
      headerTools={
        <>
          <WorkbenchSegments
            label="Recipe view"
            options={[
              { id: "preview", label: "Interactive preview", icon: <EyeIcon aria-hidden /> },
              { id: "spec", label: "Recipe spec", icon: <BookOpenIcon aria-hidden /> },
            ]}
            value={lens}
            set={setLens}
          />
          <WorkbenchAddress uri={uri} />
        </>
      }
    >
      {lens === "preview" ? (
        Preview ? <Preview /> : null
      ) : (
        <WorkbenchPage title={detail?.title ?? selected?.title} meta={detail?.summary ?? selected?.summary}>
          {detail?.usedIn && detail.usedIn.length > 0 && (
            <section className="flex flex-col gap-1.5 border-t pt-3">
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
                    <span className="text-body font-medium text-foreground">{part.name}</span>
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
        </WorkbenchPage>
      )}
    </WorkbenchSplit>
  )
}
