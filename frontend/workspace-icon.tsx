// Workspace avatar renderer and Notion/Linear-style icon picker (Monogram, searchable Lucide icons, searchable Emoji, and color swatches)

import { useMemo, useState, type CSSProperties } from "react"
import {
  ActivityIcon,
  AtomIcon,
  BlocksIcon,
  BookOpenIcon,
  BotIcon,
  BoxIcon,
  BriefcaseIcon,
  BugIcon,
  Code2Icon,
  CompassIcon,
  CpuIcon,
  DatabaseIcon,
  FileCode2Icon,
  FlameIcon,
  FlaskConicalIcon,
  FolderIcon,
  Gamepad2Icon,
  GemIcon,
  GitBranchIcon,
  GlobeIcon,
  HammerIcon,
  HomeIcon,
  InboxIcon,
  KanbanIcon,
  KeyRoundIcon,
  LayersIcon,
  LayoutGridIcon,
  LeafIcon,
  LightbulbIcon,
  ListChecksIcon,
  MapIcon,
  MicroscopeIcon,
  MusicIcon,
  NetworkIcon,
  PackageIcon,
  PaletteIcon,
  PenToolIcon,
  PuzzleIcon,
  RocketIcon,
  RotateCcwIcon,
  ScaleIcon,
  SearchIcon,
  ServerIcon,
  ShieldIcon,
  SparklesIcon,
  TerminalIcon,
  WandSparklesIcon,
  WrenchIcon,
  ZapIcon,
} from "lucide-react"
import {
  Button,
  cn,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Segmented,
} from "babavoss/ui"
import { projectMonogram } from "./icons.tsx"
import { RING } from "./skills/parts.tsx"

export interface WorkspaceColorSwatch {
  readonly id: string
  readonly label: string
  readonly bg: string
  readonly fg: string
}

export const WORKSPACE_COLORS: readonly WorkspaceColorSwatch[] = [
  { id: "slate", label: "Slate", bg: "oklch(0.45 0.02 260)", fg: "oklch(0.98 0 0)" },
  { id: "red", label: "Red", bg: "oklch(0.58 0.21 25)", fg: "oklch(0.98 0 0)" },
  { id: "orange", label: "Orange", bg: "oklch(0.66 0.19 45)", fg: "oklch(0.99 0 0)" },
  { id: "amber", label: "Amber", bg: "oklch(0.75 0.16 80)", fg: "oklch(0.2 0.03 80)" },
  { id: "green", label: "Green", bg: "oklch(0.6 0.17 150)", fg: "oklch(0.99 0 0)" },
  { id: "teal", label: "Teal", bg: "oklch(0.6 0.13 190)", fg: "oklch(0.99 0 0)" },
  { id: "blue", label: "Blue", bg: "oklch(0.58 0.19 255)", fg: "oklch(0.99 0 0)" },
  { id: "indigo", label: "Indigo", bg: "oklch(0.55 0.2 278)", fg: "oklch(0.99 0 0)" },
  { id: "violet", label: "Violet", bg: "oklch(0.58 0.21 305)", fg: "oklch(0.99 0 0)" },
  { id: "pink", label: "Pink", bg: "oklch(0.62 0.21 350)", fg: "oklch(0.99 0 0)" },
] as const

const COLOR_MAP = new Map<string, WorkspaceColorSwatch>(WORKSPACE_COLORS.map((c) => [c.id, c]))

export function workspaceColorOf(id?: string): WorkspaceColorSwatch | undefined {
  return id ? COLOR_MAP.get(id) : undefined
}

interface PickerIconDef {
  readonly id: string
  readonly keywords: string
  readonly Icon: typeof BoxIcon
}

const PICKER_ICONS: readonly PickerIconDef[] = [
  { id: "home", keywords: "home user personal house", Icon: HomeIcon },
  { id: "folder", keywords: "folder directory files workspace", Icon: FolderIcon },
  { id: "rocket", keywords: "rocket launch ship deploy startup", Icon: RocketIcon },
  { id: "sparkles", keywords: "sparkles ai magic stars", Icon: SparklesIcon },
  { id: "bot", keywords: "bot agent robot ai assistant", Icon: BotIcon },
  { id: "terminal", keywords: "terminal shell cli bash code", Icon: TerminalIcon },
  { id: "code", keywords: "code dev programming source", Icon: Code2Icon },
  { id: "file-code", keywords: "file code script module", Icon: FileCode2Icon },
  { id: "compass", keywords: "compass explore navigate map", Icon: CompassIcon },
  { id: "map", keywords: "map spatial layout plan", Icon: MapIcon },
  { id: "layers", keywords: "layers stack architecture ui", Icon: LayersIcon },
  { id: "blocks", keywords: "blocks modules components build", Icon: BlocksIcon },
  { id: "layout-grid", keywords: "grid dashboard board studio", Icon: LayoutGridIcon },
  { id: "kanban", keywords: "kanban board tasks workflow", Icon: KanbanIcon },
  { id: "list-checks", keywords: "checklist verify tests tasks", Icon: ListChecksIcon },
  { id: "microscope", keywords: "microscope inspect audit salience", Icon: MicroscopeIcon },
  { id: "flask", keywords: "flask lab experiment research science", Icon: FlaskConicalIcon },
  { id: "atom", keywords: "atom science react physics core", Icon: AtomIcon },
  { id: "cpu", keywords: "cpu hardware chip system engine", Icon: CpuIcon },
  { id: "server", keywords: "server backend daemon host cloud", Icon: ServerIcon },
  { id: "database", keywords: "database db sql storage data", Icon: DatabaseIcon },
  { id: "network", keywords: "network graph nodes api mesh", Icon: NetworkIcon },
  { id: "globe", keywords: "globe web site internet world", Icon: GlobeIcon },
  { id: "git-branch", keywords: "git branch repo worktree version", Icon: GitBranchIcon },
  { id: "package", keywords: "package sdk library bundle release", Icon: PackageIcon },
  { id: "box", keywords: "box cube container app", Icon: BoxIcon },
  { id: "puzzle", keywords: "puzzle plugin extension skill", Icon: PuzzleIcon },
  { id: "wrench", keywords: "wrench tools config fix", Icon: WrenchIcon },
  { id: "hammer", keywords: "hammer build craft forge", Icon: HammerIcon },
  { id: "bug", keywords: "bug debug issue fix", Icon: BugIcon },
  { id: "shield", keywords: "shield security guardrails auth", Icon: ShieldIcon },
  { id: "key", keywords: "key secret token auth lock", Icon: KeyRoundIcon },
  { id: "scale", keywords: "scale review balance score judge", Icon: ScaleIcon },
  { id: "activity", keywords: "activity trace pulse audit health", Icon: ActivityIcon },
  { id: "zap", keywords: "zap lightning fast energy bolt", Icon: ZapIcon },
  { id: "flame", keywords: "flame fire hot streak", Icon: FlameIcon },
  { id: "palette", keywords: "palette design art theme color", Icon: PaletteIcon },
  { id: "pen-tool", keywords: "pen design vector craft draw", Icon: PenToolIcon },
  { id: "wand", keywords: "wand magic generate create", Icon: WandSparklesIcon },
  { id: "lightbulb", keywords: "idea lightbulb think brainstorm", Icon: LightbulbIcon },
  { id: "book", keywords: "book docs notes knowledge wiki", Icon: BookOpenIcon },
  { id: "briefcase", keywords: "work business client company", Icon: BriefcaseIcon },
  { id: "inbox", keywords: "inbox mail queue triage", Icon: InboxIcon },
  { id: "gem", keywords: "gem ruby diamond precious polish", Icon: GemIcon },
  { id: "leaf", keywords: "leaf nature green eco fresh", Icon: LeafIcon },
  { id: "gamepad", keywords: "game play toy unity godot", Icon: Gamepad2Icon },
  { id: "music", keywords: "music audio sound synth", Icon: MusicIcon },
] as const

const PICKER_ICON_MAP = new Map<string, typeof BoxIcon>(PICKER_ICONS.map((item) => [item.id, item.Icon]))

interface PickerEmojiDef {
  readonly char: string
  readonly keywords: string
}

const PICKER_EMOJIS: readonly PickerEmojiDef[] = [
  { char: "🚀", keywords: "rocket launch ship deploy" },
  { char: "⚡", keywords: "zap lightning fast energy" },
  { char: "🔥", keywords: "fire flame hot" },
  { char: "✨", keywords: "sparkles magic ai stars" },
  { char: "🧠", keywords: "brain ai think mind" },
  { char: "🤖", keywords: "robot bot agent" },
  { char: "🧭", keywords: "compass explore navigate" },
  { char: "🗺️", keywords: "map world spatial" },
  { char: "🔬", keywords: "microscope inspect lab" },
  { char: "🧪", keywords: "test tube experiment lab" },
  { char: "🛠️", keywords: "tools build wrench hammer" },
  { char: "⚙️", keywords: "gear settings engine" },
  { char: "📦", keywords: "package box bundle" },
  { char: "🧩", keywords: "puzzle skill plugin" },
  { char: "🎨", keywords: "palette art design ui" },
  { char: "✏️", keywords: "pencil write edit draft" },
  { char: "📚", keywords: "books docs knowledge" },
  { char: "📝", keywords: "memo note write list" },
  { char: "🗂️", keywords: "folder index organize" },
  { char: "📌", keywords: "pin bookmark focus" },
  { char: "🎯", keywords: "target goal focus" },
  { char: "⚖️", keywords: "scale review balance" },
  { char: "🛡️", keywords: "shield security guard" },
  { char: "🔑", keywords: "key auth secret" },
  { char: "🌐", keywords: "globe web site internet" },
  { char: "💻", keywords: "laptop computer code dev" },
  { char: "🖥️", keywords: "desktop monitor screen" },
  { char: "📱", keywords: "phone mobile app" },
  { char: "🎮", keywords: "game controller play" },
  { char: "🎵", keywords: "music note audio" },
  { char: "🏠", keywords: "house home personal" },
  { char: "🏢", keywords: "office company work" },
  { char: "🌱", keywords: "seedling sprout grow new" },
  { char: "🌲", keywords: "tree pine nature" },
  { char: "🌊", keywords: "wave ocean water flow" },
  { char: "☀️", keywords: "sun light bright" },
  { char: "🌙", keywords: "moon night dark" },
  { char: "💎", keywords: "gem diamond polish" },
  { char: "🏆", keywords: "trophy win award" },
  { char: "☕", keywords: "coffee cafe morning" },
] as const

export type ParsedWorkspaceIcon =
  | { readonly kind: "monogram"; readonly text: string }
  | { readonly kind: "icon"; readonly id: string }
  | { readonly kind: "emoji"; readonly char: string }

export function parseWorkspaceIcon(raw?: string, fallbackName = "W"): ParsedWorkspaceIcon {
  const trimmed = raw?.trim() ?? ""

  if (trimmed.startsWith("icon:")) {
    const id = trimmed.slice(5).trim()
    if (id && PICKER_ICON_MAP.has(id)) {
      return { kind: "icon", id }
    }
  }
  if (trimmed.startsWith("emoji:")) {
    const char = trimmed.slice(6).trim()
    if (char) {
      return { kind: "emoji", char }
    }
  }
  if (trimmed.startsWith("monogram:")) {
    const text = trimmed.slice(9).trim().slice(0, 2)
    if (text) {
      return { kind: "monogram", text }
    }
  }

  return { kind: "monogram", text: projectMonogram(fallbackName) }
}

export function WorkspaceAvatar({
  name,
  icon,
  color,
  iconColor,
  size = "fill",
  className,
}: {
  readonly name: string
  readonly icon?: string
  readonly color?: string
  readonly iconColor?: string
  readonly size?: "sm" | "md" | "fill"
  readonly className?: string
}) {
  const parsed = parseWorkspaceIcon(icon, name)
  const bgSwatch = workspaceColorOf(color)
  const fgSwatch = workspaceColorOf(iconColor)
  const style: CSSProperties | undefined =
    bgSwatch || fgSwatch
      ? {
          ...(bgSwatch ? { backgroundColor: bgSwatch.bg } : {}),
          ...(fgSwatch ? { color: fgSwatch.bg } : bgSwatch ? { color: bgSwatch.fg } : {}),
        }
      : undefined

  const sizeClass =
    size === "sm"
      ? "size-4 rounded-[3px] text-[8px] [&_svg]:size-2.5"
      : size === "md"
        ? "size-8 rounded-[6px] text-[12px] [&_svg]:size-4"
        : "size-full rounded-[4px] text-[11px] [&_svg]:size-3.5"

  const emojiClass = size === "sm" ? "text-[10px]" : size === "md" ? "text-[16px]" : "text-[13px]"

  let content = null
  if (parsed.kind === "icon") {
    const Icon = PICKER_ICON_MAP.get(parsed.id) ?? BoxIcon
    content = <Icon aria-hidden />
  } else if (parsed.kind === "emoji") {
    content = <span className={cn("leading-none", emojiClass)}>{parsed.char}</span>
  } else {
    content = <span className="font-semibold tracking-tight leading-none uppercase">{parsed.text}</span>
  }

  return (
    <span
      aria-hidden
      style={style}
      className={cn(
        "inline-flex shrink-0 items-center justify-center select-none",
        sizeClass,
        !bgSwatch && size === "sm" && "bg-foreground/[0.08]",
        !bgSwatch && size === "md" && "bg-foreground/[0.08]",
        !bgSwatch && !fgSwatch && (size === "sm" || size === "md") && "text-foreground",
        className,
      )}
    >
      {content}
    </span>
  )
}

type PickerTab = "monogram" | "icon" | "emoji"

function SwatchRow({
  label,
  value,
  noneLabel,
  onSelect,
}: {
  readonly label: string
  readonly value?: string
  readonly noneLabel: string
  readonly onSelect: (id: string) => void
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-badge font-medium text-muted-foreground">{label}</span>
      <div className="flex items-center gap-1.5" role="radiogroup" aria-label={label}>
        <button
          type="button"
          role="radio"
          aria-checked={!value}
          aria-label={noneLabel}
          title={noneLabel}
          onClick={() => onSelect("")}
          className={cn(
            "grid size-5 shrink-0 cursor-pointer place-items-center rounded-full border border-border bg-foreground/[0.06] transition-transform hover:scale-110",
            !value && "ring-2 ring-primary ring-offset-1 ring-offset-popover",
            RING,
          )}
        >
          <span aria-hidden className="h-px w-3 -rotate-45 bg-muted-foreground/70" />
        </button>
        {WORKSPACE_COLORS.map((swatch) => {
          const selected = value === swatch.id

          return (
            <button
              key={swatch.id}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={swatch.label}
              title={swatch.label}
              style={{ backgroundColor: swatch.bg }}
              onClick={() => onSelect(swatch.id)}
              className={cn(
                "size-5 shrink-0 cursor-pointer rounded-full transition-transform hover:scale-110",
                selected && "ring-2 ring-primary ring-offset-1 ring-offset-popover",
                RING,
              )}
            />
          )
        })}
      </div>
    </div>
  )
}

export function WorkspaceIconPicker({
  name,
  icon,
  color,
  iconColor,
  onChange,
}: {
  readonly name: string
  readonly icon?: string
  readonly color?: string
  readonly iconColor?: string
  readonly onChange: (patch: { workspaceIcon?: string; workspaceColor?: string; workspaceIconColor?: string }) => void
}) {
  const parsed = parseWorkspaceIcon(icon, name)
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<PickerTab>(parsed.kind)
  const [query, setQuery] = useState("")

  const hasCustom = Boolean(icon?.trim() || color?.trim() || iconColor?.trim())
  const monogramValue = icon?.startsWith("monogram:") ? icon.slice(9) : ""
  const autoInitials = projectMonogram(name)

  const filteredIcons = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) {
      return PICKER_ICONS
    }

    return PICKER_ICONS.filter((item) => item.id.includes(q) || item.keywords.includes(q))
  }, [query])

  const filteredEmojis = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) {
      return PICKER_EMOJIS
    }

    return PICKER_EMOJIS.filter((item) => item.char.includes(q) || item.keywords.includes(q))
  }, [query])

  const rawEmojiCandidate = useMemo(() => {
    const trimmed = query.trim()
    if (!trimmed || trimmed.length > 8 || /^[a-z0-9\s_-]+$/i.test(trimmed)) {
      return ""
    }

    return trimmed
  }, [query])

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) {
          setTab(parsed.kind)
          setQuery("")
        }
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Customize workspace icon"
          className={cn(
            "inline-flex cursor-pointer items-center gap-2 rounded-md pr-2.5 pl-0.5 py-0.5 text-meta text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground",
            RING,
          )}
        >
          <WorkspaceAvatar name={name} icon={icon} color={color} iconColor={iconColor} size="md" />
          <span>Change</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-3">
        <div className="flex flex-col gap-3">
          {/* Tabs + Reset */}
          <div className="flex items-center justify-between gap-2">
            <Segmented
              label="Icon type"
              size="xs"
              value={tab}
              options={[
                { value: "monogram", label: "Monogram" },
                { value: "icon", label: "Icons" },
                { value: "emoji", label: "Emoji" },
              ]}
              onChange={(next) => {
                setTab(next)
                setQuery("")
              }}
            />

            {hasCustom && (
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                tip="Reset to default"
                onClick={() => onChange({ workspaceIcon: "", workspaceColor: "", workspaceIconColor: "" })}
              >
                <RotateCcwIcon className="size-3" />
              </Button>
            )}
          </div>

          {/* Separate Background & Icon color swatches */}
          <div className="flex flex-col gap-2">
            <SwatchRow
              label="Background"
              value={color}
              noneLabel="No background"
              onSelect={(workspaceColor) => onChange({ workspaceColor })}
            />
            {tab !== "emoji" && (
              <SwatchRow
                label="Icon"
                value={iconColor}
                noneLabel="Auto icon color"
                onSelect={(workspaceIconColor) => onChange({ workspaceIconColor })}
              />
            )}
          </div>

          {/* Tab content */}
          {tab === "monogram" && (
            <div className="flex items-center gap-2.5 pt-0.5">
              <WorkspaceAvatar name={name} icon={icon} color={color} iconColor={iconColor} size="md" />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <Input
                  value={monogramValue}
                  maxLength={2}
                  placeholder={autoInitials}
                  aria-label="Monogram letters"
                  onChange={(e) => {
                    const next = e.target.value.trim().slice(0, 2).toUpperCase()
                    onChange({ workspaceIcon: next ? `monogram:${next}` : "" })
                  }}
                  className="h-7 font-mono text-meta uppercase"
                />
                <span className="text-badge text-muted-foreground">1–2 letters · blank uses {autoInitials}</span>
              </div>
            </div>
          )}

          {tab === "icon" && (
            <div className="flex flex-col gap-2">
              <div className="relative">
                <SearchIcon
                  aria-hidden
                  className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search icons…"
                  aria-label="Search icons"
                  className="h-7 pl-7 text-meta"
                />
              </div>
              <div className="grid max-h-44 grid-cols-8 gap-1 overflow-y-auto pr-0.5">
                {filteredIcons.map(({ id, Icon }) => {
                  const selected = parsed.kind === "icon" && parsed.id === id

                  return (
                    <button
                      key={id}
                      type="button"
                      title={id}
                      aria-label={id}
                      onClick={() => onChange({ workspaceIcon: `icon:${id}` })}
                      className={cn(
                        "grid size-7 cursor-pointer place-items-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/[0.08] hover:text-foreground",
                        selected && "bg-primary/15 text-primary",
                        RING,
                      )}
                    >
                      <Icon className="size-3.5" aria-hidden />
                    </button>
                  )
                })}
                {filteredIcons.length === 0 && (
                  <p className="col-span-8 py-4 text-center text-badge text-muted-foreground">No icons match "{query}"</p>
                )}
              </div>
            </div>
          )}

          {tab === "emoji" && (
            <div className="flex flex-col gap-2">
              <div className="relative">
                <SearchIcon
                  aria-hidden
                  className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search or paste emoji…"
                  aria-label="Search or paste emoji"
                  className="h-7 pl-7 text-meta"
                />
              </div>
              {rawEmojiCandidate && (
                <button
                  type="button"
                  onClick={() => onChange({ workspaceIcon: `emoji:${rawEmojiCandidate}` })}
                  className={cn(
                    "flex cursor-pointer items-center justify-between rounded-md bg-foreground/[0.05] px-2 py-1 text-meta text-foreground hover:bg-foreground/[0.1]",
                    RING,
                  )}
                >
                  <span>Use "{rawEmojiCandidate}"</span>
                  <span className="text-base leading-none">{rawEmojiCandidate}</span>
                </button>
              )}
              <div className="grid max-h-44 grid-cols-8 gap-1 overflow-y-auto pr-0.5">
                {filteredEmojis.map(({ char, keywords }) => {
                  const selected = parsed.kind === "emoji" && parsed.char === char

                  return (
                    <button
                      key={char}
                      type="button"
                      title={keywords.split(" ")[0]}
                      aria-label={keywords.split(" ")[0]}
                      onClick={() => onChange({ workspaceIcon: `emoji:${char}` })}
                      className={cn(
                        "grid size-7 cursor-pointer place-items-center rounded-md text-[15px] leading-none transition-colors hover:bg-foreground/[0.08]",
                        selected && "bg-primary/15",
                        RING,
                      )}
                    >
                      {char}
                    </button>
                  )
                })}
                {filteredEmojis.length === 0 && !rawEmojiCandidate && (
                  <p className="col-span-8 py-4 text-center text-badge text-muted-foreground">No emoji match "{query}"</p>
                )}
              </div>
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
