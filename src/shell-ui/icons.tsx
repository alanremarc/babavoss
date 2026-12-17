// Resolves skill icon names (Lucide kebab-case or emoji) to React elements for the BabaShell rail and views

import type { ReactNode } from "react"
import {
  ActivityIcon,
  AppWindowIcon,
  BlocksIcon,
  BookOpenIcon,
  BoxIcon,
  Code2Icon,
  CompassIcon,
  CpuIcon,
  DatabaseIcon,
  EyeIcon,
  FileCode2Icon,
  FileTextIcon,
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
  PuzzleIcon,
  RadarIcon,
  RocketIcon,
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
  type LucideIcon,
} from "lucide-react"

const ICONS: Record<string, LucideIcon> = {
  activity: ActivityIcon,
  "app-window": AppWindowIcon,
  blocks: BlocksIcon,
  "book-open": BookOpenIcon,
  box: BoxIcon,
  code: Code2Icon,
  "code-2": Code2Icon,
  compass: CompassIcon,
  cpu: CpuIcon,
  database: DatabaseIcon,
  eye: EyeIcon,
  "file-code": FileCode2Icon,
  "file-text": FileTextIcon,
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
  puzzle: PuzzleIcon,
  radar: RadarIcon,
  rocket: RocketIcon,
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
