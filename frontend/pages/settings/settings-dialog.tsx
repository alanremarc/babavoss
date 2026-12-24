// The settings of Studio or of one tool, open over the page they were asked from

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "babavoss/ui"
import type { SettingsScope } from "../../core/studio-routes.ts"
import { useStudio } from "../../tab/context.ts"
import { SettingsPage } from "./settings-page.tsx"
import { ToolSettingsPanel } from "./tool-settings.tsx"

export function SettingsDialog({ scope }: { readonly scope: SettingsScope }) {
  const { bootstrap, navigate, route, toolEntries } = useStudio()
  const entry = toolEntries.find((e) => e.tool === scope.tool)

  return (
    <Dialog open onOpenChange={(open) => !open && navigate(route, { replace: true })}>
      <DialogContent
        data-slot="settings-dialog"
        aria-describedby={undefined}
        className="flex h-[min(42rem,calc(100dvh-4rem))] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl"
      >
        <DialogHeader className="h-11 shrink-0 justify-center px-5">
          <DialogTitle>
            {scope.tool ? (entry?.title ?? scope.tool) : bootstrap.vossName} settings
          </DialogTitle>
        </DialogHeader>
        {scope.tool ? <ToolSettingsPanel tool={scope.tool} /> : <SettingsPage />}
      </DialogContent>
    </Dialog>
  )
}
