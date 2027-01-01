// The icon of a file by what its name says it holds, and the icon of a folder.
import {
  Braces,
  File,
  FileArchive,
  FileCode,
  FileImage,
  FileMusic,
  FilePlay,
  FileTerminal,
  FileText,
  Folder,
  FolderOpen,
  Lock,
  Table2,
} from "lucide-react"
import type { FoldIcon } from "./fold-icon.tsx"
import type { Icon } from "./menu.tsx"

const kinds: readonly [Icon, string][] = [
  [FileCode, "ts tsx js jsx mjs cjs go rs py rb java kt swift c h cpp cs dart vue svelte html css scss sql graphql"],
  [Braces, "json jsonc json5 yaml yml toml xml"],
  [FileText, "md mdx txt rst log pdf"],
  [FileImage, "png jpg jpeg webp gif svg avif ico"],
  [FileMusic, "mp3 wav ogg m4a flac opus"],
  [FilePlay, "mp4 mov webm mkv m3u8"],
  [FileTerminal, "sh bash zsh fish"],
  [Table2, "csv tsv xlsx"],
  [FileArchive, "zip gz tar tgz zst"],
  [Lock, "lock lockb pem key"],
]
const byEnding = new Map(kinds.flatMap(([icon, endings]) => endings.split(" ").map((ending) => [ending, icon])))

/** The icon of a folder in a `Tree`, closed and open. `fileTree` gives it to every folder. */
export const folderIcon: FoldIcon = {
  closed: Folder,
  open: FolderOpen,
  motion: { duration: 160, enter: { opacity: 0, scale: 0.75 }, exit: { opacity: 0, scale: 0.9 } },
}

/** Finds the icon of a file by its name. */
export function fileIcon(name: string): Icon {
  return byEnding.get(name.slice(name.lastIndexOf(".") + 1).toLowerCase()) ?? File
}
