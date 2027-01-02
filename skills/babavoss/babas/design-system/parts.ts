// Every part of the design system with its example, once running and once as text.
import type { ComponentType } from "react"
import Colors from "./examples/colors.tsx"
import colorsCode from "./examples/colors.tsx?raw"
import Text from "./examples/text.tsx"
import textCode from "./examples/text.tsx?raw"
import Icons from "./examples/icons.tsx"
import iconsCode from "./examples/icons.tsx?raw"
import OwnPart from "./examples/own-part.tsx"
import ownPartCode from "./examples/own-part.tsx?raw"
import UsePalette from "./examples/use-palette.tsx"
import usePaletteCode from "./examples/use-palette.tsx?raw"
import Column from "./examples/column.tsx"
import columnCode from "./examples/column.tsx?raw"
import Split from "./examples/split.tsx"
import splitCode from "./examples/split.tsx?raw"
import Studio from "./examples/studio.tsx"
import studioCode from "./examples/studio.tsx?raw"
import StudioBeside from "./examples/studio-beside.tsx"
import studioBesideCode from "./examples/studio-beside.tsx?raw"
import Outline from "./examples/outline.tsx"
import outlineCode from "./examples/outline.tsx?raw"
import List from "./examples/list.tsx"
import listCode from "./examples/list.tsx?raw"
import Stage from "./examples/stage.tsx"
import stageCode from "./examples/stage.tsx?raw"
import Document from "./examples/document.tsx"
import documentCode from "./examples/document.tsx?raw"
import Properties from "./examples/properties.tsx"
import propertiesCode from "./examples/properties.tsx?raw"
import Transcript from "./examples/transcript.tsx"
import transcriptCode from "./examples/transcript.tsx?raw"
import Strip from "./examples/strip.tsx"
import stripCode from "./examples/strip.tsx?raw"
import Transport from "./examples/transport.tsx"
import transportCode from "./examples/transport.tsx?raw"
import Custom from "./examples/custom.tsx"
import customCode from "./examples/custom.tsx?raw"
import Stack from "./examples/stack.tsx"
import stackCode from "./examples/stack.tsx?raw"
import Inline from "./examples/inline.tsx"
import inlineCode from "./examples/inline.tsx?raw"
import Grid from "./examples/grid.tsx"
import gridCode from "./examples/grid.tsx?raw"
import Section from "./examples/section.tsx"
import sectionCode from "./examples/section.tsx?raw"
import Card from "./examples/card.tsx"
import cardCode from "./examples/card.tsx?raw"
import Scroll from "./examples/scroll.tsx"
import scrollCode from "./examples/scroll.tsx?raw"
import Prose from "./examples/prose.tsx"
import proseCode from "./examples/prose.tsx?raw"
import Markdown from "./examples/markdown.tsx"
import markdownCode from "./examples/markdown.tsx?raw"
import Code from "./examples/code.tsx"
import codeCode from "./examples/code.tsx?raw"
import Diff from "./examples/diff.tsx"
import diffCode from "./examples/diff.tsx?raw"
import Safe from "./examples/safe.tsx"
import safeCode from "./examples/safe.tsx?raw"
import Rows from "./examples/rows.tsx"
import rowsCode from "./examples/rows.tsx?raw"
import Facts from "./examples/facts.tsx"
import factsCode from "./examples/facts.tsx?raw"
import Collection from "./examples/collection.tsx"
import collectionCode from "./examples/collection.tsx?raw"
import JumpList from "./examples/jump-list.tsx"
import jumpListCode from "./examples/jump-list.tsx?raw"
import Columns from "./examples/columns.tsx"
import columnsCode from "./examples/columns.tsx?raw"
import Progress from "./examples/progress.tsx"
import progressCode from "./examples/progress.tsx?raw"
import Jobs from "./examples/jobs.tsx"
import jobsCode from "./examples/jobs.tsx?raw"
import BarChart from "./examples/bar-chart.tsx"
import barChartCode from "./examples/bar-chart.tsx?raw"
import Diagram from "./examples/diagram.tsx"
import diagramCode from "./examples/diagram.tsx?raw"
import Status from "./examples/status.tsx"
import statusCode from "./examples/status.tsx?raw"
import Badge from "./examples/badge.tsx"
import badgeCode from "./examples/badge.tsx?raw"
import Mark from "./examples/mark.tsx"
import markCode from "./examples/mark.tsx?raw"
import Button from "./examples/button.tsx"
import buttonCode from "./examples/button.tsx?raw"
import Action from "./examples/action.tsx"
import actionCode from "./examples/action.tsx?raw"
import Preview from "./examples/preview.tsx"
import previewCode from "./examples/preview.tsx?raw"
import Select from "./examples/select.tsx"
import selectCode from "./examples/select.tsx?raw"
import Segmented from "./examples/segmented.tsx"
import segmentedCode from "./examples/segmented.tsx?raw"
import Switch from "./examples/switch.tsx"
import switchCode from "./examples/switch.tsx?raw"
import Slider from "./examples/slider.tsx"
import sliderCode from "./examples/slider.tsx?raw"
import Field from "./examples/field.tsx"
import fieldCode from "./examples/field.tsx?raw"
import SearchField from "./examples/search-field.tsx"
import searchFieldCode from "./examples/search-field.tsx?raw"
import Link from "./examples/link.tsx"
import linkCode from "./examples/link.tsx?raw"
import Refresh from "./examples/refresh.tsx"
import refreshCode from "./examples/refresh.tsx?raw"
import Dialog from "./examples/dialog.tsx"
import dialogCode from "./examples/dialog.tsx?raw"
import Form from "./examples/form.tsx"
import formCode from "./examples/form.tsx?raw"
import Popover from "./examples/popover.tsx"
import popoverCode from "./examples/popover.tsx?raw"
import Hint from "./examples/hint.tsx"
import hintCode from "./examples/hint.tsx?raw"
import ActionMenu from "./examples/action-menu.tsx"
import actionMenuCode from "./examples/action-menu.tsx?raw"
import Toolbar from "./examples/toolbar.tsx"
import toolbarCode from "./examples/toolbar.tsx?raw"
import Tree from "./examples/tree.tsx"
import treeCode from "./examples/tree.tsx?raw"
import Menu from "./examples/menu.tsx"
import menuCode from "./examples/menu.tsx?raw"
import FileTabs from "./examples/file-tabs.tsx"
import fileTabsCode from "./examples/file-tabs.tsx?raw"
import UseKeys from "./examples/use-keys.tsx"
import useKeysCode from "./examples/use-keys.tsx?raw"
import UseActions from "./examples/use-actions.tsx"
import useActionsCode from "./examples/use-actions.tsx?raw"
import Notice from "./examples/notice.tsx"
import noticeCode from "./examples/notice.tsx?raw"
import Settings from "./examples/settings.tsx"
import settingsCode from "./examples/settings.tsx?raw"
import Source from "./examples/source.tsx"
import sourceCode from "./examples/source.tsx?raw"
import Page from "./examples/page.tsx"
import pageCode from "./examples/page.tsx?raw"

export interface Part {
  id: string
  title: string
  Example: ComponentType
  code: string
  /** The exports it shows, by their names in voss.d.ts. The first one says what the part is for. */
  names: readonly string[]
  purpose?: string
  /** A layout fills its place, so the example needs a height. */
  height?: number
}

export const groups: Readonly<Record<string, readonly Part[]>> = {
  Foundations: [
    {
      id: "colors",
      title: "Colors",
      Example: Colors,
      code: colorsCode,
      names: [],
      purpose: "Every color of the theme, in both palettes, as a CSS variable.",
    },
    { id: "text", title: "Text", Example: Text, code: textCode, names: ["Text"] },
    {
      id: "icons",
      title: "Icons",
      Example: Icons,
      code: iconsCode,
      names: [],
      purpose: "Any icon of Lucide. A baba carries only those it uses.",
    },
    {
      id: "own-part",
      title: "Your own part",
      Example: OwnPart,
      code: ownPartCode,
      names: [],
      purpose: "Plain React and CSS go between any two parts. The theme is there as variables.",
    },
    {
      id: "use-palette",
      title: "Palette in code",
      Example: UsePalette,
      code: usePaletteCode,
      names: ["usePalette"],
    },
  ],
  "Page layouts": [
    {
      id: "column",
      title: "Column",
      Example: Column,
      code: columnCode,
      names: ["Column", "ColumnLevel", "ColumnView", "Read"],
      height: 320,
    },
    {
      id: "split",
      title: "Split",
      Example: Split,
      code: splitCode,
      names: ["Split", "SplitLevel", "SplitView"],
      purpose:
        "Many objects at the side and the open one on a sheet. Each has its own bar of controls, and the bar over a tree also has the menu of the selected item.",
      height: 380,
    },
    {
      id: "studio",
      title: "Studio",
      Example: Studio,
      code: studioCode,
      names: ["Studio", "StudioLevel", "StudioView"],
      height: 460,
    },
    {
      id: "studio-beside",
      title: "Choice in the work",
      Example: StudioBeside,
      code: studioBesideCode,
      names: [],
      purpose:
        "A row of the work opens its inspector at every width, and the work stays. The search of the list and the toolbar of the level share one bar.",
      height: 460,
    },
  ],
  "Slot layouts": [
    { id: "outline", title: "Outline", Example: Outline, code: outlineCode, names: ["Outline"], height: 190 },
    { id: "list", title: "List", Example: List, code: listCode, names: ["List"], height: 230 },
    { id: "stage", title: "Stage", Example: Stage, code: stageCode, names: ["Stage"], height: 300 },
    { id: "document", title: "Document", Example: Document, code: documentCode, names: ["Document"], height: 200 },
    {
      id: "properties",
      title: "Properties",
      Example: Properties,
      code: propertiesCode,
      names: ["Properties"],
      height: 520,
    },
    {
      id: "transcript",
      title: "Transcript",
      Example: Transcript,
      code: transcriptCode,
      names: ["Transcript"],
      height: 240,
    },
    { id: "strip", title: "Strip", Example: Strip, code: stripCode, names: ["Strip"] },
    { id: "transport", title: "Transport", Example: Transport, code: transportCode, names: ["Transport", "Timeline"] },
    { id: "custom", title: "Custom", Example: Custom, code: customCode, names: ["Custom"], height: 160 },
  ],
  Arrangement: [
    { id: "stack", title: "Stack", Example: Stack, code: stackCode, names: ["Stack"] },
    { id: "inline", title: "Inline", Example: Inline, code: inlineCode, names: ["Inline"] },
    { id: "grid", title: "Grid", Example: Grid, code: gridCode, names: ["Grid"] },
    { id: "section", title: "Section", Example: Section, code: sectionCode, names: ["Section"] },
    { id: "card", title: "Card", Example: Card, code: cardCode, names: ["Card"] },
    { id: "scroll", title: "Scroll", Example: Scroll, code: scrollCode, names: ["Scroll"] },
    { id: "prose", title: "Prose", Example: Prose, code: proseCode, names: ["Prose"] },
    { id: "markdown", title: "Markdown", Example: Markdown, code: markdownCode, names: ["Markdown"] },
    { id: "code", title: "Code", Example: Code, code: codeCode, names: ["Code"] },
    { id: "diff", title: "Diff", Example: Diff, code: diffCode, names: ["Diff", "DiffHandle"] },
    {
      id: "source",
      title: "Source",
      Example: Source,
      code: sourceCode,
      names: ["Source", "SourceNote", "SourceHandle"],
      height: 190,
    },
    { id: "file-tabs", title: "File tabs", Example: FileTabs, code: fileTabsCode, names: ["FileTabs", "FileTab"] },
    { id: "page", title: "Page", Example: Page, code: pageCode, names: ["Page", "PageHandle"], height: 380 },
    { id: "safe", title: "Safe", Example: Safe, code: safeCode, names: ["Safe"] },
  ],
  Objects: [
    { id: "rows", title: "Rows", Example: Rows, code: rowsCode, names: ["Rows", "Row"] },
    {
      id: "tree",
      title: "Tree",
      Example: Tree,
      code: treeCode,
      names: ["Tree", "TreeItem", "FoldIcon", "IconMotion", "IconLook", "fileTree", "foldTree", "openTree", "copy"],
    },
    { id: "facts", title: "Facts", Example: Facts, code: factsCode, names: ["Facts"] },
    { id: "collection", title: "Collection", Example: Collection, code: collectionCode, names: ["Collection"] },
    { id: "jump-list", title: "JumpList", Example: JumpList, code: jumpListCode, names: ["JumpList"] },
    {
      id: "columns",
      title: "Rows with columns",
      Example: Columns,
      code: columnsCode,
      names: ["RowColumn"],
      purpose: "Objects compared by the same few facts. A click on a head sorts them.",
    },
    { id: "progress", title: "Progress", Example: Progress, code: progressCode, names: ["Progress"] },
    { id: "jobs", title: "Jobs", Example: Jobs, code: jobsCode, names: ["Jobs", "JobItem"] },
    { id: "bar-chart", title: "BarChart", Example: BarChart, code: barChartCode, names: ["BarChart"] },
    { id: "diagram", title: "Diagram", Example: Diagram, code: diagramCode, names: ["Diagram"] },
    { id: "preview", title: "Preview", Example: Preview, code: previewCode, names: ["Preview"] },
    { id: "status", title: "Status", Example: Status, code: statusCode, names: ["Status"] },
    { id: "badge", title: "Badge", Example: Badge, code: badgeCode, names: ["Badge"] },
    { id: "mark", title: "Mark", Example: Mark, code: markCode, names: ["Mark"] },
  ],
  Controls: [
    { id: "button", title: "Button", Example: Button, code: buttonCode, names: ["Button"] },
    { id: "action", title: "Action", Example: Action, code: actionCode, names: ["Action", "ActionProps"] },
    {
      id: "use-actions",
      title: "Actions",
      Example: UseActions,
      code: useActionsCode,
      names: ["useActions", "MenuAction"],
    },
    {
      id: "toolbar",
      title: "Toolbar",
      Example: Toolbar,
      code: toolbarCode,
      names: ["Toolbar", "Divider"],
      purpose:
        "Controls in one line, with the same room on all sides of them. As the toolbar of a page layout they float over the top of the work, and fold behind three dots beside its title where they do not fit, as in Split, Studio and Choice in the work.",
    },
    { id: "use-keys", title: "Keys", Example: UseKeys, code: useKeysCode, names: ["useKeys"] },
    {
      id: "select",
      title: "Select",
      purpose: "One choice out of several, found by typing. Track also creates an option when none has the typed name.",
      Example: Select,
      code: selectCode,
      names: ["Select"],
    },
    { id: "segmented", title: "Segmented", Example: Segmented, code: segmentedCode, names: ["Segmented"] },
    { id: "switch", title: "Switch", Example: Switch, code: switchCode, names: ["Switch"] },
    { id: "slider", title: "Slider", Example: Slider, code: sliderCode, names: ["Slider"] },
    {
      id: "field",
      title: "Field",
      Example: Field,
      code: fieldCode,
      names: ["Field", "Input", "Textarea"],
      purpose: "Names the one control inside it. Input takes one line, Textarea several.",
    },
    { id: "search-field", title: "SearchField", Example: SearchField, code: searchFieldCode, names: ["SearchField"] },
    { id: "link", title: "Link", Example: Link, code: linkCode, names: ["Link"] },
    { id: "refresh", title: "Refresh", Example: Refresh, code: refreshCode, names: ["Refresh"] },
  ],
  "On demand": [
    { id: "form", title: "Form", Example: Form, code: formCode, names: ["Form", "FormField"] },
    {
      id: "dialog",
      title: "Dialog",
      Example: Dialog,
      code: dialogCode,
      names: ["Dialog", "DialogContent", "DialogTitle", "DialogDescription"],
    },
    {
      id: "popover",
      title: "Popover",
      Example: Popover,
      code: popoverCode,
      names: ["Popover", "PopoverTrigger", "PopoverContent"],
    },
    {
      id: "settings",
      title: "Settings",
      purpose:
        "Settings that are tried out while the work is in view. Each section is about one thing, and its lines have a name and a value, some with buttons behind it. The filter of a list needs no section.",
      Example: Settings,
      code: settingsCode,
      names: ["Settings"],
    },
    { id: "notice", title: "Notice", Example: Notice, code: noticeCode, names: ["Notice", "notify", "Told"] },
    { id: "hint", title: "Hint", Example: Hint, code: hintCode, names: ["Hint"] },
    { id: "menu", title: "Menu", Example: Menu, code: menuCode, names: ["Menu", "MenuAction"] },
    { id: "action-menu", title: "ActionMenu", Example: ActionMenu, code: actionMenuCode, names: ["ActionMenu"] },
  ],
}
