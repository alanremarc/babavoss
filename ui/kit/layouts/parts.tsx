// Re-exports of the 2-layer composable layout system (`Frame`, `Sidebar`, `Content`, `Header`, `Toolbar`).
// Level 1 frames (`Frame.Split`, `Frame.Canvas`, `Frame.Sheet`) own outer chrome, `:root[data-side]` alignment,
// worktree-persisted widths/collapse (`id`), and `<640px` narrow drawers. Level 2 namespaces fill each slot and
// automatically stamp `data-baba-layout` for Edit Mode X-Ray.
export { Frame, FrameCanvas, FrameSheet, FrameSplit, useSidebar } from "./frame.tsx"
export { Sidebar, SidebarField, SidebarGroup, SidebarItem, SidebarList, SidebarScrub, SidebarSection, SidebarTabs, SidebarTree, type SidebarTabItem, type StatusTone } from "./sidebar.tsx"
export { Content, ContentEmpty, ContentError, ContentGrid, ContentList, ContentProse, ContentRow, ContentSplit, ContentStage, ContentTable, useNarrow, type TableColumn } from "./content.tsx"
export { ContentMarkdown, type MarkdownDensity, type MarkdownProps } from "./markdown.tsx"
export { Header, HeaderBar, HeaderCopy, HeaderCrumb, HeaderMenu, HeaderSegments, HeaderSpacer, HeaderTitle, Toolbar, ToolbarDivider, ToolbarFloating } from "./bars.tsx"
