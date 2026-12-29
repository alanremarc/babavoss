// Home reviews a native folder selection and confirms its public project name.
import { useEffect, useState } from "react"
import { FolderOpen, LoaderCircle } from "lucide-react"
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle, Input, voss } from "@voss/baba"

interface Choice {
  selection?: string
  folder: string
  name: string
  count: number
  existing?: boolean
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
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let current = true
    voss.host.write<Choice | null>("chooseProject", null).then(
      (result) => {
        if (!current) return
        if (!result) return close()
        setName(result.name)
        setChoice(result)
      },
      (e: Error) => {
        if (current) setError(e.message)
      }
    )
    return () => {
      current = false
    }
  }, [attempt])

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
    setAttempt((n) => n + 1)
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) close()
      }}
    >
      <DialogContent showCloseButton={false} className="gap-3 p-4 sm:max-w-[380px]">
        <div className="space-y-1">
          <DialogTitle className="text-lg font-semibold tracking-tight">Add project</DialogTitle>
          <DialogDescription>
            {choice?.existing
              ? "This folder is already in Home."
              : choice
                ? "Only add projects you trust. Voss can run their babas."
                : "Choose a project folder on the host desktop."}
          </DialogDescription>
        </div>
        {choice ? (
          <div className="flex min-w-0 flex-col gap-3">
            <div className="flex items-center gap-2 rounded-2xl bg-muted px-3 py-2">
              <FolderOpen className="size-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium" title={choice.folder}>
                  {choice.folder.split("/").pop()}
                </p>
                <p className="truncate text-xs text-muted-foreground" title={choice.folder} dir="rtl">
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
          <>
            {error && (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            )}
            <div className="flex items-center justify-end gap-1">
              {!error && (
                <LoaderCircle
                  aria-label="Choosing folder"
                  className="mr-auto size-4 animate-spin text-muted-foreground"
                />
              )}
              <Button variant="ghost" onClick={close}>
                {error ? "Cancel" : "Close"}
              </Button>
              {error && <Button onClick={chooseAgain}>Choose folder</Button>}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
