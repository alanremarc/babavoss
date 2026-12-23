// One home in one browser tab: the screens of its babas, its pages, and the HUD over them

import { CircleAlertIcon } from "lucide-react"
import { Alert, AlertTitle } from "babavoss/ui"
import type { ApiHomeSummary, StudioBootstrap } from "../sdk/contracts/index.ts"
import { pageOf } from "./core/studio-routes.ts"
import { Hud } from "./hud/hud.tsx"
import { AuditPage } from "./pages/audit/audit-page.tsx"
import { BabaScreens } from "./pages/baba-screens.tsx"
import { SettingsDialog } from "./pages/settings/settings-dialog.tsx"
import { SkillPage } from "./pages/skills/skill-page.tsx"
import { StudioPage } from "./pages/studio-page.tsx"
import { Toasts } from "./parts/toasts.tsx"
import { StudioContext } from "./tab/context.ts"
import { useHomeTab } from "./tab/use-home-tab.ts"

export function Studio({
  bootstrap,
  initialHome,
}: {
  readonly bootstrap: StudioBootstrap
  readonly initialHome: ApiHomeSummary
}) {
  const { studio, parsedRoute, activeBabaId, settingsScope, previousBabaId, lostConnection, toasts } = useHomeTab(bootstrap, initialHome)
  const alone = parsedRoute.kind === "home"
  const page = pageOf(parsedRoute)

  return (
    <StudioContext.Provider value={studio}>
      <div className="flex h-dvh min-h-64 overflow-hidden bg-background text-body text-foreground">
        <main className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {activeBabaId && studio.loadingIds.has(activeBabaId) && (
            <div aria-hidden={false} data-slot="studio-loading-line" className="pointer-events-none absolute inset-x-0 top-0 z-40 h-0.5 overflow-hidden">
              <span className="baba-load-slide block h-full w-1/2 rounded-full bg-primary/70 motion-reduce:w-full" />
            </div>
          )}

          {lostConnection && (
            <div className="pointer-events-none absolute inset-x-0 top-0 z-50 flex justify-center p-2 *:pointer-events-auto">
              <Alert className="w-auto shadow-md">
                <CircleAlertIcon />
                <AlertTitle>Reconnecting</AlertTitle>
              </Alert>
            </div>
          )}

          <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
            {/* With no baba and no page in view, the palette is the page */}
            {alone && <section data-slot="nothing-in-view" className="absolute inset-0 z-10 bg-well" />}

            {/* An audit and one skill's views are pages of their own; settings open over them */}
            {page && (
              <section className="absolute inset-0 z-10 flex min-h-0 flex-col bg-background">
                <StudioPage scope={page}>
                  {page.view === "audit" ? (
                    <AuditPage
                      key={page.kind}
                      skill={page.kind === "skill" ? page.skillSlug : undefined}
                      voss={page.kind === "voss"}
                    />
                  ) : (
                    <SkillPage />
                  )}
                </StudioPage>
              </section>
            )}

            <BabaScreens activeId={activeBabaId} />
          </div>

          <Hud activeBabaId={activeBabaId} alone={alone} previousBabaId={previousBabaId} />
        </main>

        {settingsScope && <SettingsDialog scope={settingsScope} />}
        <Toasts toasts={toasts} />
      </div>
    </StudioContext.Provider>
  )
}
