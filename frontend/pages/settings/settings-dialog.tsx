// The settings of the voss, of the home or of one skill, open over the page they were asked from

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "babavoss/ui"
import { placeLabel } from "../../core/homes.ts"
import type { SettingsScope } from "../../core/studio-routes.ts"
import { useStudio } from "../../tab/context.ts"
import { SettingsPage } from "./settings-page.tsx"
import { SkillSettingsPanel } from "./skill-settings.tsx"

export function SettingsDialog({ scope }: { readonly scope: SettingsScope }) {
  const { bootstrap, home, navigate, route, skillEntries } = useStudio()
  const entry = skillEntries.find((e) => e.skill === scope.skill)

  return (
    <Dialog open onOpenChange={(open) => !open && navigate(route, { replace: true })}>
      <DialogContent
        data-slot="settings-dialog"
        aria-describedby={undefined}
        className="flex h-[min(42rem,calc(100dvh-4rem))] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl"
      >
        <DialogHeader className="h-11 shrink-0 justify-center px-5">
          <DialogTitle>
            {scope.skill
              ? (entry?.title ?? scope.skill)
              : scope.voss
                ? bootstrap.vossName
                : placeLabel(home)}{" "}
            settings
          </DialogTitle>
        </DialogHeader>
        {scope.skill ? (
          <SkillSettingsPanel skill={scope.skill} />
        ) : (
          <SettingsPage key={scope.voss ? "voss" : "home"} layer={scope.voss ? "person" : "local"} />
        )}
      </DialogContent>
    </Dialog>
  )
}
