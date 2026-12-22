// What the person can do to one baba: the same menu in the baba bar and in the list on the home page

import {
  CopyIcon,
  ExternalLinkIcon,
  PencilIcon,
  PlusIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  ScrollTextIcon,
  ShuffleIcon,
  Trash2Icon,
  Undo2Icon,
  XIcon,
} from "lucide-react"
import { DropdownMenuItem, DropdownMenuSeparator } from "babavoss/ui"
import type { ApiBabaSummary } from "../sdk/contracts/index.ts"
import { isAwake, isOpen } from "./babas.ts"
import { useStudio } from "./context.tsx"
import { skillPageOf } from "./skill-entry.ts"

export function BabaMenuItems({ baba, onRename }: { readonly baba: ApiBabaSummary; readonly onRename: () => void }) {
  const { closeBaba, deleteBaba, navigate, notify, openBaba, redrawBaba, reloadBaba, resetBaba, skillEntries, undoReset } = useStudio()
  const skill = skillEntries.find((entry) => entry.skill === baba.skill)

  return (
    <>
      <DropdownMenuItem onSelect={onRename}>
        <PencilIcon aria-hidden />
        Rename
      </DropdownMenuItem>
      <DropdownMenuItem
        onSelect={(e) => {
          e.preventDefault() // stays open, so the person can draw until one fits
          void redrawBaba(baba.babaId)
        }}
      >
        <ShuffleIcon aria-hidden />
        New avatar
      </DropdownMenuItem>
      {skill?.opensBabas && (
        <DropdownMenuItem onSelect={() => void openBaba(baba.skill)}>
          <PlusIcon aria-hidden />
          New {baba.skill} baba
        </DropdownMenuItem>
      )}
      {skill && (
        <DropdownMenuItem onSelect={() => navigate(skillPageOf(skill))}>
          <ScrollTextIcon aria-hidden />
          Show skill
        </DropdownMenuItem>
      )}
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={() => void resetBaba(baba.babaId)}>
        <RotateCcwIcon aria-hidden />
        Reset
      </DropdownMenuItem>
      {baba.canUndo && (
        <DropdownMenuItem onSelect={() => void undoReset(baba.babaId)}>
          <Undo2Icon aria-hidden />
          Undo reset
        </DropdownMenuItem>
      )}
      {(isAwake(baba) || baba.updateFailed) && (
        <DropdownMenuItem onSelect={() => void reloadBaba(baba.babaId)}>
          <RefreshCwIcon aria-hidden />
          Reload
        </DropdownMenuItem>
      )}
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={() => window.open(baba.url, "_blank", "noopener")}>
        <ExternalLinkIcon aria-hidden />
        Pop out
      </DropdownMenuItem>
      <DropdownMenuItem
        onSelect={() => {
          void navigator.clipboard?.writeText(baba.babaId)
          notify(`Copied ${baba.babaId}`)
        }}
      >
        <CopyIcon aria-hidden />
        Copy id
      </DropdownMenuItem>
      {isOpen(baba) && (
        <DropdownMenuItem onSelect={() => void closeBaba(baba.babaId)}>
          <XIcon aria-hidden />
          Close
        </DropdownMenuItem>
      )}
      <DropdownMenuSeparator />
      <DropdownMenuItem variant="destructive" onSelect={() => void deleteBaba(baba.babaId)}>
        <Trash2Icon aria-hidden />
        Delete
      </DropdownMenuItem>
    </>
  )
}
