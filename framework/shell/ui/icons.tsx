// Resolves a surface's declared Lucide icon name (`package.json` `"baba".icon`, e.g. `"layout-template"`) to a
// React element for the shell rail and command-palette launcher, falling back cleanly to `BoxIcon`.
import type { ReactNode } from "react"
import {
  ActivityIcon,
  BarChart3Icon,
  BookOpenIcon,
  BoxIcon,
  BugIcon,
  CheckSquareIcon,
  Code2Icon,
  CompassIcon,
  CpuIcon,
  DatabaseIcon,
  FileCode2Icon,
  FileTextIcon,
  FolderIcon,
  GitBranchIcon,
  GitPullRequestIcon,
  GlobeIcon,
  ImageIcon,
  KanbanIcon,
  LayersIcon,
  LayoutGridIcon,
  LayoutTemplateIcon,
  NetworkIcon,
  PaletteIcon,
  PlayIcon,
  SearchIcon,
  SlidersHorizontalIcon,
  SparklesIcon,
  TableIcon,
  TerminalIcon,
  Wand2Icon,
  WrenchIcon,
  type LucideIcon,
} from "lucide-react"

const ICONS: Record<string, LucideIcon> = {
  activity: ActivityIcon,
  "bar-chart-3": BarChart3Icon,
  "book-open": BookOpenIcon,
  box: BoxIcon,
  bug: BugIcon,
  "check-square": CheckSquareIcon,
  "code-2": Code2Icon,
  compass: CompassIcon,
  cpu: CpuIcon,
  database: DatabaseIcon,
  "file-code-2": FileCode2Icon,
  "file-text": FileTextIcon,
  folder: FolderIcon,
  "git-branch": GitBranchIcon,
  "git-pull-request": GitPullRequestIcon,
  globe: GlobeIcon,
  image: ImageIcon,
  kanban: KanbanIcon,
  layers: LayersIcon,
  "layout-grid": LayoutGridIcon,
  "layout-template": LayoutTemplateIcon,
  network: NetworkIcon,
  palette: PaletteIcon,
  play: PlayIcon,
  search: SearchIcon,
  sliders: SlidersHorizontalIcon,
  "sliders-horizontal": SlidersHorizontalIcon,
  sparkles: SparklesIcon,
  table: TableIcon,
  terminal: TerminalIcon,
  "wand-2": Wand2Icon,
  wrench: WrenchIcon,
}

/** Returns a rendered icon element for a kebab-case Lucide icon name, or `BoxIcon` when omitted or unknown. */
export function iconFor(name: string | undefined): ReactNode {
  const Icon = (name ? ICONS[name.trim().toLowerCase()] : undefined) ?? BoxIcon

  return <Icon aria-hidden />
}
