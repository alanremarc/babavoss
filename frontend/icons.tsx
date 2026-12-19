// Resolves skill icon names (Lucide kebab-case or emoji) to React elements for the Baba Studio tab strip and views

import type { ReactNode } from "react"
import {
  ActivityIcon,
  AlertTriangleIcon,
  AppWindowIcon,
  ArrowLeftIcon,
  ArrowUpIcon,
  BlocksIcon,
  BookOpenIcon,
  BoxIcon,
  CheckIcon,
  Code2Icon,
  CompassIcon,
  CornerLeftUpIcon,
  CpuIcon,
  DatabaseIcon,
  EyeIcon,
  FileCode2Icon,
  FileTextIcon,
  FolderIcon,
  FolderTreeIcon,
  GitBranchIcon,
  GlobeIcon,
  ImageIcon,
  KanbanIcon,
  LayersIcon,
  LayoutGridIcon,
  ListChecksIcon,
  MapIcon,
  MicroscopeIcon,
  NetworkIcon,
  NotebookIcon,
  PackageIcon,
  PaletteIcon,
  PenToolIcon,
  PlusIcon,
  PuzzleIcon,
  RadarIcon,
  RefreshCwIcon,
  RocketIcon,
  SaveIcon,
  ScaleIcon,
  ScrollTextIcon,
  SearchIcon,
  ShapesIcon,
  ShieldIcon,
  SlidersHorizontalIcon,
  SparklesIcon,
  TableIcon,
  TerminalIcon,
  Wand2Icon,
  WorkflowIcon,
  WrenchIcon,
  XIcon,
  type LucideIcon,
} from "lucide-react"

const ICONS: Record<string, LucideIcon> = {
  activity: ActivityIcon,
  "alert-triangle": AlertTriangleIcon,
  "app-window": AppWindowIcon,
  "arrow-left": ArrowLeftIcon,
  "arrow-up": ArrowUpIcon,
  blocks: BlocksIcon,
  "book-open": BookOpenIcon,
  box: BoxIcon,
  check: CheckIcon,
  code: Code2Icon,
  "code-2": Code2Icon,
  compass: CompassIcon,
  "corner-left-up": CornerLeftUpIcon,
  cpu: CpuIcon,
  database: DatabaseIcon,
  eye: EyeIcon,
  "file-code": FileCode2Icon,
  "file-text": FileTextIcon,
  folder: FolderIcon,
  "folder-tree": FolderTreeIcon,
  "git-branch": GitBranchIcon,
  globe: GlobeIcon,
  grid: LayoutGridIcon,
  image: ImageIcon,
  kanban: KanbanIcon,
  layers: LayersIcon,
  "layout-grid": LayoutGridIcon,
  "list-checks": ListChecksIcon,
  map: MapIcon,
  microscope: MicroscopeIcon,
  network: NetworkIcon,
  notebook: NotebookIcon,
  package: PackageIcon,
  palette: PaletteIcon,
  "pen-tool": PenToolIcon,
  plus: PlusIcon,
  puzzle: PuzzleIcon,
  radar: RadarIcon,
  "refresh-cw": RefreshCwIcon,
  rocket: RocketIcon,
  save: SaveIcon,
  scale: ScaleIcon,
  "scroll-text": ScrollTextIcon,
  search: SearchIcon,
  shapes: ShapesIcon,
  shield: ShieldIcon,
  sliders: SlidersHorizontalIcon,
  sparkles: SparklesIcon,
  table: TableIcon,
  terminal: TerminalIcon,
  "wand-2": Wand2Icon,
  workflow: WorkflowIcon,
  wrench: WrenchIcon,
  x: XIcon,
}

export function iconFor(name: string | undefined): ReactNode {
  const trimmed = name?.trim()

  if (!trimmed) {
    return <BoxIcon aria-hidden />
  }
  if (trimmed.length <= 8 && /[^\x00-\x7F]/.test(trimmed)) {
    return (
      <span aria-hidden className="inline-flex items-center justify-center text-[0.9em] leading-none">
        {trimmed}
      </span>
    )
  }

  const Icon = ICONS[trimmed.toLowerCase()] ?? BoxIcon

  return <Icon aria-hidden />
}

export function skillIconOrMonogram(icon: string | undefined, skillName: string): ReactNode {
  if (icon?.trim()) {
    return iconFor(icon)
  }

  return (
    <span
      aria-hidden
      className="inline-flex items-center justify-center font-mono text-[10px] font-medium tracking-tight leading-none uppercase select-none"
    >
      {projectMonogram(skillName)}
    </span>
  )
}

export function projectMonogram(name: string): string {
  const cleaned = name.trim()

  if (!cleaned) {
    return "P"
  }
  const tokens = cleaned
    .split(/[\s\-_/.()[\]]+/)
    .map((t) => t.replace(/[^A-Za-z0-9]/g, ""))
    .filter(Boolean)

  if (tokens.length >= 2) {
    return `${tokens[0]![0]!}${tokens[1]![0]!}`.toUpperCase()
  }

  const single = tokens[0] ?? cleaned
  const camelMatch = /^[a-z0-9]+([A-Z])/.exec(single)

  if (camelMatch) {
    return `${single[0]!}${camelMatch[1]!}`.toUpperCase()
  }

  return single.slice(0, 2).toUpperCase()
}

export function ProjectMonogram({ name, className }: { readonly name: string; readonly className?: string }) {
  return (
    <span
      aria-hidden
      className={
        className ??
        "inline-flex size-full items-center justify-center rounded-full text-[11px] font-semibold tracking-tight leading-none uppercase select-none"
      }
    >
      {projectMonogram(name)}
    </span>
  )
}
