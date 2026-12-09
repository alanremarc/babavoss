// Keyboard shortcuts editor and key recorder inside the shell's Settings modal.
import { useState } from "react"
import { Button } from "../../../kit/components/button"
import { mac, RECORDING_MARK } from "../../ui/shortcuts.ts"
import { chordOf, clashing, COMMANDS, isCommand, parse, shown, type CommandId } from "../src/keys.ts"
import type { Settings } from "../src/settings.ts"
import { Section } from "./parts.tsx"

type Row = { command: CommandId; does: string; keys: string; default?: string }
const MODIFIER_KEYS = new Set(["Shift", "Control", "Alt", "Meta", "OS", "Hyper", "Super"])

export function KeyboardShortcuts({ settings, save }: { settings: Settings; save: (patch: Partial<Settings>) => Promise<void> }) {
  const [refused, setRefused] = useState<{ at: string; reason: string }>()
  const rows: Row[] = (Object.keys(COMMANDS) as CommandId[]).map((command) => ({
    command,
    does: COMMANDS[command].does,
    keys: settings.keys[command] ?? COMMANDS[command].keys,
    ...(settings.keys[command] !== undefined && { default: COMMANDS[command].keys }),
  }))
  const changed = rows.some((row) => row.default !== undefined)

  const bind = async (command: CommandId, keys: string): Promise<boolean> => {
    const parsed = parse(keys)

    if ("refused" in parsed) {
      setRefused({ at: command, reason: parsed.refused })

      return false
    }

    const clash = clashing(settings.keys, command, parsed.keys)

    if (clash) {
      setRefused({ at: command, reason: `${parsed.keys} is bound to ${clash} already: bind ${clash} to other keys first, or choose others` })

      return false
    }

    const { [command]: _, ...rest } = settings.keys
    const nextKeys = parsed.keys === COMMANDS[command].keys ? rest : { ...rest, [command]: parsed.keys }

    setRefused(undefined)
    await save({ keys: nextKeys })

    return true
  }

  const reset = async (command: CommandId | "all") => {
    if (command === "all") {
      setRefused(undefined)
      await save({ keys: {} })

      return
    }

    const { [command]: _, ...rest } = settings.keys
    const clash = clashing(rest, command, COMMANDS[command].keys)

    if (clash) {
      setRefused({ at: command, reason: `${COMMANDS[command].keys}, the default of ${command}, is bound to ${clash} now: bind ${clash} to other keys first` })

      return
    }

    setRefused(undefined)
    await save({ keys: rest })
  }

  return (
    <Section
      title="Key bindings"
      action={
        changed && (
          <Button variant="ghost" size="xs" onClick={() => void reset("all")}>
            Reset all
          </Button>
        )
      }
    >
      {rows.map((row) => (
        <Binding
          key={row.command}
          row={row}
          refused={refused?.at === row.command ? refused.reason : undefined}
          bind={(keys) => bind(row.command, keys)}
          reset={() => void reset(row.command)}
          cancel={() => setRefused(undefined)}
        />
      ))}
      <p className="text-meta text-muted-foreground">Click a shortcut, then press the keys; Escape gives up. They work anywhere but while you write in a field.</p>
      {refused?.at === "all" && <p role="alert" className="text-destructive">{refused.reason}</p>}
    </Section>
  )
}

function Binding({
  row,
  refused,
  bind,
  reset,
  cancel,
}: {
  row: Row
  refused?: string
  bind: (keys: string) => Promise<boolean>
  reset: () => void
  cancel: () => void
}) {
  const [recording, setRecording] = useState(false)
  const label = isCommand(row.command) ? COMMANDS[row.command].label : row.command

  return (
    <div className="flex flex-col py-1">
      <div className="flex min-h-8 items-center justify-between gap-4">
        <span className="flex min-w-0 flex-col">
          <span className="text-foreground">{label}</span>
          <span className="truncate text-meta text-muted-foreground">{COMMANDS[row.command]?.does ?? row.does}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1">
          {row.default !== undefined && (
            <Button variant="ghost" size="xs" title={`Back to ${shown(row.default, mac)}`} onClick={reset}>
              Reset
            </Button>
          )}
          <Button
            variant="outline"
            size="xs"
            {...{ [RECORDING_MARK]: recording ? "" : undefined }}
            aria-label={recording ? `Press the keys for ${label}; Escape gives up` : `${label}: ${shown(row.keys, mac)}; click to change`}
            className="min-w-20 font-mono tabular-nums data-[recording]:border-primary data-[recording]:text-primary"
            data-recording={recording || undefined}
            onClick={() => setRecording(true)}
            onBlur={() => setRecording(false)}
            onKeyDown={(event) => {
              if (!recording) return
              event.preventDefault()
              event.stopPropagation()
              if (event.key === "Escape") {
                setRecording(false)
                cancel()

                return
              }
              if (MODIFIER_KEYS.has(event.key)) return

              const chord = chordOf(event, mac)

              if (chord) void bind(chord).then((ok) => ok && setRecording(false))
            }}
          >
            {recording ? "Press keys…" : shown(row.keys, mac)}
          </Button>
        </span>
      </div>
      {refused && (
        <p role="alert" className="text-meta text-destructive">
          {refused}
        </p>
      )}
    </div>
  )
}
