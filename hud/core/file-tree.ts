// Turn paths into nested folders, the way file trees show them.

export interface PathNode<T> {
  /** The whole path. */
  id: string
  title: string
  /** The file itself. A folder has none. */
  file?: T
  items?: PathNode<T>[]
}

/** Folders come first, and a folder that holds nothing but another one shares its row. */
export function nestPaths<T>(files: readonly T[], pathOf: (file: T) => string): PathNode<T>[] {
  const root: PathNode<T>[] = []
  const folders = new Map<string, PathNode<T>[]>([["", root]])
  function within(path: string): PathNode<T>[] {
    const known = folders.get(path)
    if (known) return known
    const cut = path.lastIndexOf("/")
    const items: PathNode<T>[] = []
    folders.set(path, items)
    within(path.slice(0, Math.max(cut, 0))).push({ id: path, title: path.slice(cut + 1), items })
    return items
  }
  for (const file of files) {
    const path = pathOf(file)
    const cut = path.lastIndexOf("/")
    within(path.slice(0, Math.max(cut, 0))).push({ id: path, title: path.slice(cut + 1), file })
  }
  const order = new Intl.Collator("en", { numeric: true })
  function tidy(nodes: PathNode<T>[]): PathNode<T>[] {
    return nodes
      .map((node) => {
        while (node.items?.length === 1 && node.items[0]!.items) {
          const [only] = node.items
          node = { ...only!, title: node.title + "/" + only!.title }
        }
        return node.items ? { ...node, items: tidy(node.items) } : node
      })
      .sort((a, b) => Number(!a.items) - Number(!b.items) || order.compare(a.title, b.title))
  }
  return tidy(root)
}
