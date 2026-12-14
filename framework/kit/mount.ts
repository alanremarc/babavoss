// Where a page stands below its address. A session's shell is at the root of its runtime's own port, and at `/NAME`, the
// session's name, behind the front door; a surface's page is below that, at `MOUNT/_s/SURFACE`. The shell's page says its
// mount in `<meta name="babavoss:mount">`; a surface's page says its base, whose head is its session's mount.
const said = (name: string): string | undefined =>
  typeof document === "undefined" ? undefined : document.querySelector<HTMLMetaElement>(`meta[name="babavoss:${name}"]`)?.content

/** The mount of this page's own door, as the page says it: `/NAME` on a session's shell, "" on any other page. */
export const doorMount = (): string => (said("mount") ?? "").replace(/\/$/, "")

/** The mount of the session this page belongs to, the shell's or a surface's: "" at a runtime's own root. */
export function sessionMount(): string {
  if (said("mount") !== undefined) return doorMount()

  const base = said("base") ?? ""
  const at = base.indexOf("/_s/")

  return at > 0 ? base.slice(0, at) : ""
}
