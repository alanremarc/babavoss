// Home walks through the folders of the machine that Voss runs on, and confirms the public name of the chosen project.
import { useEffect, useRef, useState } from "react"
import { ArrowUp, Folder, FolderOpen, Package } from "lucide-react"
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Input,
  Row,
  Rows,
  Scroll,
  SearchField,
  voss,
} from "voss"

interface Choice {
  selection?: string
  folder: string
  name: string
  count: number
  existing?: boolean
}

interface Listed {
  path: string
  parent?: string
  folders: { name: string; project?: boolean }[]
}

interface Props {
  projects: Record<string, string>
  close: () => void
  done: (name: string) => void
}

export function AddProject({ projects, close, done }: Props) {
  const [choice, setChoice] = useState<Choice>()
  const [name, setName] = useState("")
  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)
  const [listed, setListed] = useState<Listed>()
  const [find, setFind] = useState("")
  /** Only the last folder asked for counts. */
  const asked = useRef(0)

  async function ask<T>(answer: Promise<T>, take: (value: T) => void) {
    const n = ++asked.current
    setError("")
    try {
      const value = await answer
      if (n === asked.current) take(value)
    } catch (e) {
      if (n === asked.current) setError(e instanceof Error ? e.message : "This folder can’t be read")
    }
  }
  const go = (path: string) =>
    ask(voss.host.read<Listed>("folder", path), (value) => {
      setListed(value)
      setFind("")
    })
  const choose = (path: string) =>
    ask(voss.host.write<Choice>("chooseProject", path), (value) => {
      setName(value.name)
      setChoice(value)
    })
  useEffect(() => {
    void go("")
    return () => void asked.current++
  }, [])

  const inside = (name: string) => (listed!.path === "/" ? "" : listed!.path) + "/" + name
  const wanted = find.trim().toLowerCase()
  const folders = (listed?.folders ?? []).filter((f) => f.name.toLowerCase().includes(wanted))

  let issue = ""
  if (choice && !choice.existing) {
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) issue = "Use lowercase letters, numbers and single hyphens."
    else if (name === "personal" || name === "project" || name === "settings" || Object.hasOwn(projects, name))
      issue = "Choose another name. This one is taken."
  }

  async function submit() {
    if (!choice || issue || saving) return
    if (choice.existing) return done(name)
    setSaving(true)
    setError("")
    try {
      await voss.host.write("addProject", { selection: choice.selection, name })
      done(name)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t add the project")
      setSaving(false)
    }
  }
  function chooseAgain() {
    setChoice(undefined)
    setError("")
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) close()
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="gap-3 p-4 sm:max-w-[380px]"
        aria-describedby={choice ? undefined : ""}
        onOpenAutoFocus={(e) => {
          // On a phone the keyboard would take the room of the list.
          if (matchMedia("(pointer: coarse)").matches) return
          e.preventDefault()
          document.getElementById("find-folder")?.focus()
        }}
      >
        <div className="space-y-1">
          <DialogTitle className="text-lg font-semibold tracking-tight">Add project</DialogTitle>
          {choice && (
            <DialogDescription>
              {choice.existing
                ? "This folder is already in Home."
                : "Only add projects you trust. Voss can run their babas."}
            </DialogDescription>
          )}
        </div>
        {choice ? (
          <div className="flex min-w-0 flex-col gap-3">
            <div className="flex items-center gap-2 rounded-2xl bg-muted px-3 py-2">
              <FolderOpen className="size-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium" title={choice.folder}>
                  {choice.folder.split("/").pop()}
                </p>
                <p className="truncate text-left text-xs text-muted-foreground" title={choice.folder} dir="rtl">
                  <bdi>{choice.folder}</bdi>
                </p>
              </div>
              <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={chooseAgain}>
                Change
              </Button>
            </div>
            {choice.existing ? (
              <p className="truncate font-medium">{choice.name}</p>
            ) : (
              <label className="space-y-1.5 font-medium">
                Project name
                <Input
                  autoFocus
                  autoComplete="off"
                  spellCheck={false}
                  className="h-9 pointer-coarse:text-[16px]"
                  value={name}
                  maxLength={255}
                  disabled={saving}
                  aria-label="Project name"
                  aria-invalid={!!issue}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing && !e.repeat) void submit()
                  }}
                  onChange={(e) => {
                    setName(e.target.value)
                    setError("")
                  }}
                />
              </label>
            )}
            {(issue || error) && (
              <p role="alert" className="text-destructive">
                {issue || error}
              </p>
            )}
            <div className="flex items-center justify-end gap-1">
              {!choice.existing && (
                <span className="mr-auto text-xs text-muted-foreground">
                  {choice.count === 1 ? "1 baba" : choice.count + " babas"}
                </span>
              )}
              <Button type="button" variant="ghost" disabled={saving} onClick={close}>
                Cancel
              </Button>
              <Button onClick={submit} disabled={saving || !!issue}>
                {choice.existing ? "Open project" : saving ? "Adding…" : "Add project"}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex min-w-0 flex-col gap-2">
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="icon"
                hint="Folder above"
                disabled={!listed?.parent}
                onClick={() => void go(listed!.parent!)}
              >
                <ArrowUp />
              </Button>
              <p className="min-w-0 flex-1 truncate font-medium" title={listed?.path} data-folder={listed?.path}>
                {listed && (listed.path.split("/").pop() || "/")}
              </p>
            </div>
            <SearchField search={find} onSearch={setFind} placeholder="Find a folder" searchID="find-folder" />
            <Scroll key={listed?.path} className="h-72 max-h-[45dvh] flex-none">
              <Rows empty={listed ? (wanted ? "No folder has this name" : "No folders in here") : undefined}>
                {folders.map((f) => (
                  <Row
                    key={f.name}
                    id={f.name}
                    title={f.name}
                    icon={f.project ? Package : Folder}
                    value={f.project ? "Project" : undefined}
                    onOpen={() => void go(inside(f.name))}
                  />
                ))}
              </Rows>
            </Scroll>
            {error && (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            )}
            <div className="flex items-center justify-end gap-1">
              <Button variant="ghost" onClick={close}>
                Cancel
              </Button>
              <Button disabled={!listed} onClick={() => void choose(listed!.path)}>
                Choose this folder
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
