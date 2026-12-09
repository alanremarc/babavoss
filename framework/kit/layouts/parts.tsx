// Re-exports of the 2-layer composable layout system (`Frame`, `Sidebar`, `Content`, `Header`, `Toolbar`) alongside
// backwards-compatible `Workbench*` aliases so existing surfaces continue to resolve cleanly.
export { Frame, FrameCanvas, FrameSheet, FrameSplit, useSidebar } from "./frame.tsx"
export { Sidebar, SidebarGroup, SidebarItem, SidebarList, SidebarScrub, SidebarSection, SidebarTree, WorkbenchSidebar, workbenchSidebarRow } from "./sidebar.tsx"
export { Content, ContentEmpty, ContentGrid, ContentList, ContentProse, ContentRow, ContentSplit, ContentStage, useNarrow } from "./content.tsx"
export { Header, HeaderBar, HeaderCopy, HeaderCrumb, HeaderSegments, HeaderSpacer, Toolbar, ToolbarDivider, ToolbarFloating } from "./bars.tsx"

export { HeaderBar as WorkbenchToolbar, HeaderSpacer as WorkbenchSpacer, HeaderSegments as WorkbenchSegments, HeaderCopy as WorkbenchAddress } from "./bars.tsx"
export { ContentProse as WorkbenchPage, ContentEmpty as WorkbenchEmpty } from "./content.tsx"
export { FrameSplit as WorkbenchSplit, FrameCanvas as WorkbenchCanvas } from "./frame.tsx"
export { SidebarTree as WorkbenchTree, SidebarGroup as WorkbenchTreeGroup, SidebarItem as WorkbenchTreeItem } from "./sidebar.tsx"
