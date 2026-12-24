// The floating bar at the bottom left of a session: what is in view, and a menu of everything the person can do to it

import { useState } from "react"
import {
  CopyPlusIcon,
  DownloadIcon,
  EllipsisIcon,
  EyeIcon,
  EyeOffIcon,
  PencilIcon,
  RotateCcwIcon,
  RotateCwIcon,
  ScrollTextIcon,
  SearchIcon,
  SettingsIcon,
  UndoIcon,
} from "lucide-react"
import type { SessionSummary } from "../contracts/index.ts"
import { Badge } from "../ui/badge.tsx"
import { cn } from "../ui/cn.ts"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu.tsx"
import { useHud } from "./context.ts"
import { StatusDot } from "./marks.tsx"
import { focusScreen } from "./screen-frame.tsx"

const BUTTON =
  "flex h-full cursor-pointer items-center rounded-full text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"

function BarMenu({
  session,
  open,
  onOpenChange,
  onRename,
}: {
  readonly session: SessionSummary
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly onRename: () => void
}) {
  const { actions, attempt, data, navigate, openPalette, shortcut } = useHud()
  const { showBar } = data.settings

  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger aria-label={`Actions of ${session.name}`} className={cn(BUTTON, "w-7 justify-center data-open:text-foreground")}>
        <EllipsisIcon className="size-3.5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="top"
        sideOffset={8}
        className="w-52"
        onCloseAutoFocus={(event) => {
          // Focus goes back to the button, but it would keep a hidden bar in view, or leave a dialog that an action opened.
          if (showBar && !document.querySelector('[role="dialog"]')) return
          event.preventDefault()
          focusScreen()
        }}
      >
        <DropdownMenuItem onSelect={openPalette}>
          <SearchIcon /> Palette <DropdownMenuShortcut>{shortcut}</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onRename}>
          <PencilIcon /> Rename
        </DropdownMenuItem>
        {session.canUndo && (
          <DropdownMenuItem onSelect={() => void actions.undo(session)}>
            <UndoIcon /> Undo
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={() => void actions.fork(session)}>
          <CopyPlusIcon /> Fork
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void actions.reset(session)}>
          <RotateCcwIcon /> Reset
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void actions.reload(session)}>
          <RotateCwIcon /> Reload
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void actions.exportJson(session)}>
          <DownloadIcon /> Export JSON
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate({ kind: "audit", sessionId: session.sessionId })}>
          <ScrollTextIcon /> Audit
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => navigate({ kind: "settings" })}>
          <SettingsIcon /> Settings
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void attempt(() => data.patchSettings({ showBar: !showBar }))}>
          {showBar ? <EyeOffIcon /> : <EyeIcon />} {showBar ? "Hide bar" : "Keep bar in view"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function Bar({ session, onRename }: { readonly session: SessionSummary; readonly onRename: () => void }) {
  const { data, openPalette, shortcut } = useHud()
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const isHidden = !data.settings.showBar

  return (
    // A hidden bar leaves a small handle in the corner. Pointing at it, or reaching it with Tab, shows the bar.
    <div className={cn("group fixed bottom-0 left-0 z-30", isHidden && "size-8")}>
      {isHidden && (
        <button
          type="button"
          tabIndex={-1}
          aria-hidden
          data-slot="bar-handle"
          // Without a pointer that hovers, a tap focuses the handle, and that shows the bar as well.
          onClick={(event) => event.currentTarget.focus()}
          className="absolute inset-0 outline-none"
        >
          <span
            className={cn("absolute bottom-1.5 left-1.5 h-1 w-6 rounded-full", session.status === "error" ? "bg-destructive" : "bg-foreground/20")}
          />
        </button>
      )}
      <div
        data-slot="bar"
        className={cn(
          "absolute bottom-3 left-3 flex h-7 w-max max-w-[min(26rem,calc(100vw-1.5rem))] items-center rounded-full border border-border bg-popover shadow-popover transition-opacity",
          isHidden &&
            !isMenuOpen &&
            "pointer-events-none opacity-0 group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100",
        )}
      >
        <button
          type="button"
          onClick={openPalette}
          title={`${session.error ?? "Switch session"} (${shortcut})`}
          className={cn(BUTTON, "min-w-0 gap-2 pr-1 pl-2.5")}
        >
          <StatusDot status={session.status} className={session.status === "error" ? "size-2" : ""} />
          <span className="max-w-40 shrink-0 truncate font-medium text-foreground">{session.name}</span>
          {session.title && <span className="truncate">{session.title}</span>}
          <Badge className="tabular-nums">gen {session.gen}</Badge>
        </button>
        <BarMenu session={session} open={isMenuOpen} onOpenChange={setIsMenuOpen} onRename={onRename} />
      </div>
    </div>
  )
}
