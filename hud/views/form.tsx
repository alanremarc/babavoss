// A small form over the screen. What was typed stays until it is saved or cancelled, also when the form is closed by a slip.
import { useId, useState } from "react"
import type { KeyboardEvent } from "react"
import { useDraft } from "../adapters/baba.ts"
import { Button } from "../ui/button.tsx"
import { Dialog, DialogContent, DialogTitle } from "../ui/dialog.tsx"
import { Field, Textarea } from "../ui/field.tsx"
import { Input } from "../ui/input.tsx"
import { Text } from "../ui/layout.tsx"
import { Segmented } from "../ui/segmented.tsx"
import { Select } from "../ui/select.tsx"

export interface FormField {
  label: string
  /** What it says when the form opens. */
  value?: string
  /** `line` by default. `short` has room for two lines, `long` for a text. */
  kind?: "line" | "short" | "long"
  /** A fixed choice in place of typing. */
  options?: readonly { value: string; label: string }[]
  /** Earlier values to pick from while typing. */
  suggest?: readonly string[]
}

/** Asks for a few texts in a dialog and saves them. Open it by rendering it. */
export function Form<K extends string>({
  id,
  title,
  fields,
  action = "Save",
  save,
  onClose,
}: {
  /** Names its draft, such as `ticket 12`. */
  id: string
  title: string
  fields: Readonly<Record<K, FormField>>
  action?: string
  /**
   * An error keeps the form open and shows its message. `was` holds what the fields said when the person began. When
   * somebody else changed one since, return what it says now, and the person decides which text stays.
   */
  save: (values: Record<K, string>, was: Record<K, string>) => Promise<{ changed?: Partial<Record<K, string>> } | void>
  onClose: (saved: boolean) => void
}) {
  const keys = Object.keys(fields) as K[]
  const start = Object.fromEntries(keys.map((key) => [key, fields[key].value ?? ""])) as Record<K, string>
  const [{ values, was }, keep, drop] = useDraft("form " + id, { values: start, was: start })
  const [refused, setRefused] = useState("")
  const [theirs, setTheirs] = useState<Partial<Record<K, string>>>({})
  const [busy, setBusy] = useState(false)
  const conflict = Object.keys(theirs).length > 0

  async function submit() {
    if (busy) return
    setBusy(true)
    setRefused("")
    try {
      const { changed = {} } = (await save(values, was)) ?? {}
      if (!Object.keys(changed).length) {
        drop()
        return onClose(true)
      }
      setTheirs(changed)
      // Saving again replaces the text that is shown, not one that nobody has seen.
      keep({ values, was: { ...was, ...changed } })
    } catch (error) {
      setRefused(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }
  // The sandbox blocks a form that submits, so Enter is taken here.
  function onKeyDown(e: KeyboardEvent) {
    const long = e.target instanceof HTMLTextAreaElement
    if (e.key !== "Enter" || !(long ? e.metaKey || e.ctrlKey : e.target instanceof HTMLInputElement)) return
    e.preventDefault()
    void submit()
  }
  return (
    <Dialog open onOpenChange={() => onClose(false)}>
      <DialogContent className="sm:max-w-lg">
        <DialogTitle>{title}</DialogTitle>
        <div className="grid gap-4" onKeyDown={onKeyDown}>
          {keys.map((key) => (
            <div key={key} className="grid gap-2">
              <Control
                field={fields[key]}
                value={values[key]}
                onChange={(value) => keep({ values: { ...values, [key]: value }, was })}
              />
              {theirs[key] !== undefined && (
                <div className="max-h-[20dvh] overflow-auto rounded-2xl bg-muted px-3 py-2 text-base select-text">
                  <Text size="note" tone="warning">
                    Changed meanwhile
                  </Text>
                  <Text>{theirs[key] || "Empty"}</Text>
                </div>
              )}
            </div>
          ))}
          <div className="flex items-center justify-end gap-2">
            {refused && (
              <Text role="alert" tone="danger" className="mr-auto">
                {refused}
              </Text>
            )}
            <Button
              variant="ghost"
              onClick={() => {
                drop()
                onClose(false)
              }}
            >
              Cancel
            </Button>
            <Button disabled={busy} onClick={() => void submit()}>
              {conflict ? "Replace" : action}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** A choice stays in view when there are few options and all of them fit beside each other on a phone. */
const inView = (options: readonly { label: string }[]) =>
  options.length <= 3 && options.reduce((n, o) => n + o.label.length, 0) <= 36

function Control({
  field: { label, kind = "line", options, suggest },
  value,
  onChange,
}: {
  field: FormField
  value: string
  onChange: (value: string) => void
}) {
  const list = useId()
  if (options) {
    // The controls take no empty value, and "none" is often one of the choices.
    const choice = {
      label,
      value: "=" + value,
      options: options.map((o) => ({ value: "=" + o.value, label: o.label })),
      onChange: (next: string) => onChange(next.slice(1)),
    }
    return (
      <div className="grid justify-items-start gap-1.5 text-sm">
        <span className="text-muted-foreground">{label}</span>
        {inView(options) ? <Segmented {...choice} /> : <Select {...choice} />}
      </div>
    )
  }
  if (kind !== "line")
    return (
      <Field label={label}>
        <Textarea
          className="max-h-[45dvh]"
          rows={kind === "short" ? 2 : 7}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </Field>
    )
  return (
    <Field label={label}>
      <Input
        className="[&::-webkit-calendar-picker-indicator]:scale-75 [&::-webkit-calendar-picker-indicator]:opacity-40!"
        value={value}
        list={suggest?.length ? list : undefined}
        onChange={(e) => onChange(e.target.value)}
      />
      {!!suggest?.length && (
        <datalist id={list}>
          {suggest.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      )}
    </Field>
  )
}
