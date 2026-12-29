// The way from the first screen of a baba down to one object, and back up, as the address tells it.
import type { ReactNode } from "react"
import { update, useDescription, useFrame } from "../adapters/baba.ts"
import type { Patch } from "../contracts/sdk.ts"
import { Screen } from "../ui/screen.tsx"
import type { Read } from "../ui/screen.tsx"

export interface Level {
  /** The fields of the address that name this object. The first level has none. */
  fields?: readonly string[]
  /** Whether it is on the way. By default it is when all its fields are filled. */
  open?: boolean
  /** Other fields that end with it, such as a search. */
  leave?: Patch
  /** The list it belongs to. Back leads there when the object was opened by its address alone. */
  list?: { title: string; at: Patch }
  /** Called for the screen, and for the title that Back names. */
  show: () => Shown
}
export interface Shown {
  title: string
  /** A fuller name for the HUD and pins, where nothing around it says what it belongs to. */
  name?: string
  /** A shorter name for Back, such as `#16`, when the title is a sentence. */
  short?: string
  detail?: ReactNode
  actions?: ReactNode
  /** What this screen reads. It gets the refresh button, the progress and the errors. */
  reads?: Read | readonly Read[]
  body?: ReactNode
}

/** One screen per object. The last open level is on the screen, Back names the one above and takes this one out of the address. */
export function Levels({ id, levels }: { id: string; levels: readonly Level[] }) {
  const frame = useFrame()
  const path = levels.filter(({ open, fields = [] }) => open ?? fields.every((field) => !!frame[field]?.length))
  const level = path.at(-1)!
  const above = path.at(-2)
  const { title, name, detail, actions, reads, body } = level.show()
  // Before the object is read, its screen goes by the name of the baba.
  useDescription(frame, { title: name || title || levels[0]!.show().title })
  // An object that was opened by its address alone still has a list around it.
  const list = above === levels[0] ? level.list : undefined
  const up = above?.show()
  const out = Object.fromEntries((level.fields ?? []).map((field) => [field, null]))
  return (
    <Screen
      id={id}
      place={JSON.stringify(path.flatMap(({ fields = [] }) => fields.map((field) => [field, frame[field]])))}
      title={title}
      detail={detail}
      back={
        above && {
          label: list?.title || up!.short || up!.title || levels[0]!.show().title,
          onClick: () => update({ ...out, ...level.leave, ...list?.at }),
        }
      }
      actions={actions}
      reads={reads}
    >
      {body}
    </Screen>
  )
}
