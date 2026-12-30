// Runs an action that has no button of its own on the screen, because a menu, a key or the search started it.
import { useState, useSyncExternalStore } from "react"
import { questionOf } from "../core/consequence.ts"
import { Confirm, useWork } from "./confirm.tsx"
import type { Question } from "./confirm.tsx"
import type { MenuAction } from "./menu.tsx"
import { notify } from "./notices.tsx"

interface Asked {
  question: Question & { title: string }
  go: string
  run: () => unknown
}
let asked: Asked | undefined
let tell = () => {}
const subscribe = (draw: () => void) => {
  tell = draw
  return () => void (tell = () => {})
}

const refuse = (error: unknown) =>
  notify({ text: error instanceof Error ? error.message : String(error), tone: "danger" })

/**
 * Asks first where the action says so. A refusal stands in the corner, since what started it is gone. Work that takes a
 * while is given back.
 */
export function perform({ label, run, confirm, consequence, disabled }: MenuAction): Promise<unknown> | undefined {
  if (disabled || !run) return
  const question = questionOf(label, confirm, consequence)
  if (question) {
    asked = { question, go: label, run }
    tell()
    return
  }
  try {
    const work = run()
    if (work instanceof Promise) return work.catch(refuse)
  } catch (error) {
    refuse(error)
  }
}

/** The question of such an action. One stands in every page. */
export function Asking() {
  const now = useSyncExternalStore(subscribe, () => asked)
  const [closed, setClosed] = useState<Asked>()
  const work = useWork()
  // The question stays while its dialog leaves.
  return (
    now && (
      <Confirm
        open={now !== closed}
        onOpen={(open) => !open && setClosed(now)}
        question={now.question}
        go={now.go}
        work={work}
        run={now.run}
      />
    )
  )
}
